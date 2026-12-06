const express = require('express');
const mongoose = require('mongoose');
const path = require('node:path');
const studentRoutes = require('./routes/studentRoutes');
const skillAnalysisRoutes = require('./routes/skillAnalysis');
const { isAdmin, login, logout, limitRequests } = require('./middleware/access');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY_HOPS) {
    app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
}

app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Pact-Request') !== '1') {
        return res.status(403).json({ error: 'Request header required' });
    }
    next();
});
app.use('/api', express.json({ limit: '64kb' }));

app.get('/api/health', (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({
        status: connected ? 'ok' : 'unavailable',
        timestamp: new Date().toISOString(),
        database: connected ? 'connected' : 'disconnected'
    });
});
app.get('/api/admin/session', (req, res) => res.json({ authenticated: isAdmin(req) }));
app.post('/api/admin/session', limitRequests('admin-login', 10, 15 * 60_000), login);
app.delete('/api/admin/session', logout);
app.use('/api/students', studentRoutes);
app.use('/api/skill-analysis', skillAnalysisRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found' }));

if (process.env.NODE_ENV === 'production') {
    const dist = path.resolve(__dirname, '../client/dist');
    app.use(express.static(dist));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
    app.get('/', (req, res) => res.json({
        message: 'PACT API Server',
        version: '1.0.0',
        endpoints: { students: '/api/students', health: '/api/health' }
    }));
}

app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.too.large' || err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'Request is too large' });
    }
    if (err.type === 'entity.parse.failed' || err.name === 'MulterError') {
        return res.status(400).json({ error: 'Invalid request body' });
    }
    console.error('Request failed:', err.name);
    res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
