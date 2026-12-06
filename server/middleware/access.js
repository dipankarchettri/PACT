const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');

const sessions = new Map();
const attempts = new Map();
const adminCookie = 'pact_admin';
const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api'
};

function digest(value) {
    return createHash('sha256').update(value).digest();
}

function readAdminToken(req) {
    return req.headers.cookie?.match(/(?:^|;\s*)pact_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
}

function startSession(identity, lifetime) {
    const now = Date.now();

    for (const [token, session] of sessions) {
        if (session.expires <= now) sessions.delete(token);
    }

    if (sessions.size >= 10_000) return null;

    const token = randomBytes(32).toString('hex');
    sessions.set(token, { ...identity, expires: now + lifetime });
    return token;
}

function getSession(token) {
    const session = sessions.get(token);
    if (session?.expires > Date.now()) return session;
    sessions.delete(token);
    return null;
}

function isAdmin(req) {
    return getSession(readAdminToken(req))?.role === 'admin';
}

function requireAdmin(req, res, next) {
    if (!isAdmin(req)) return res.status(401).json({ error: 'Admin sign-in required' });
    next();
}

function requireProfileEditor(req, res, next) {
    if (isAdmin(req)) return next();

    const token = req.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const session = getSession(token);
    if (session?.role !== 'student' || session.studentId !== req.params.id) {
        return res.status(401).json({ error: 'Verify your email to edit this profile' });
    }

    req.studentSession = session;
    next();
}

function limitRequests(name, limit, windowMs) {
    return (req, res, next) => {
        const now = Date.now();
        const key = name + ':' + req.ip;
        let bucket = attempts.get(key);
        if (!bucket || bucket.expires <= now) {
            if (attempts.size >= 10_000) {
                for (const [id, entry] of attempts) {
                    if (entry.expires <= now) attempts.delete(id);
                }
                if (attempts.size >= 10_000) {
                    return res.status(429).json({ error: 'Please try again later' });
                }
            }
            bucket = { count: 0, expires: now + windowMs };
            attempts.set(key, bucket);
        }
        if (bucket.count >= limit) {
            res.set('Retry-After', String(Math.ceil((bucket.expires - now) / 1000)));
            return res.status(429).json({ error: 'Please try again later' });
        }
        bucket.count++;
        next();
    };
}

function login(req, res) {
    const configuredPassword = process.env.ADMIN_PASSWORD;
    const { password } = req.body || {};
    if (!configuredPassword) return res.status(503).json({ error: 'Admin sign-in is unavailable' });
    if (typeof password !== 'string' || !timingSafeEqual(digest(password), digest(configuredPassword))) {
        return res.status(401).json({ error: 'Incorrect password' });
    }

    const lifetime = 8 * 60 * 60 * 1000;
    const token = startSession({ role: 'admin' }, lifetime);
    if (!token) return res.status(503).json({ error: 'Please try again later' });

    sessions.delete(readAdminToken(req));
    res.cookie(adminCookie, token, { ...cookieOptions, maxAge: lifetime });
    res.json({ authenticated: true });
}

function logout(req, res) {
    sessions.delete(readAdminToken(req));
    res.clearCookie(adminCookie, cookieOptions);
    res.sendStatus(204);
}

module.exports = { isAdmin, requireAdmin, requireProfileEditor, limitRequests, startSession, login, logout };
