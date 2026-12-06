const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { before, after, mock, test } = require('node:test');
const mongoose = require('mongoose');

process.env.ADMIN_PASSWORD = 'isolated-pact-test-password';

const codes = new Map();
mock.method(require('../services/emailService'), 'sendOTP', async (email, code) => {
    codes.set(email, code);
    return true;
});

const app = require('../app');
const Student = require('../models/Student');
let server;
let base;

before(async () => {
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port + '/api';
});

after(async () => {
    if (!server?.listening) return;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

function request(path, { method = 'GET', body, cookie, token, header = true } = {}) {
    const headers = {};
    if (header) headers['X-Pact-Request'] = '1';
    if (cookie) headers.Cookie = cookie;
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body && !(body instanceof FormData)) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(body);
    }
    return fetch(base + path, { method, headers, body });
}

async function login() {
    const result = await request('/admin/session', { method: 'POST', body: { password: process.env.ADMIN_PASSWORD } });
    assert.equal(result.status, 200);
    const cookie = result.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    return cookie.split(';')[0];
}

test('liveness, API errors, and server-controlled admin sessions', async () => {
    assert.equal((await request('/health')).status, 503);
    assert.equal((await request('/unknown')).status, 404);
    assert.equal((await request('/students?admin=true')).status, 401);
    assert.equal((await request('/students/refresh-all', { method: 'POST' })).status, 401);
    assert.equal((await request('/students', { method: 'POST', body: {} })).status, 401);

    const cookie = await login();
    assert.deepEqual(await (await request('/admin/session', { cookie })).json(), { authenticated: true });
    assert.equal((await request('/admin/session', { method: 'DELETE', cookie, header: false })).status, 403);
    assert.equal((await request('/admin/session', { method: 'DELETE', cookie })).status, 204);
    assert.deepEqual(await (await request('/admin/session', { cookie })).json(), { authenticated: false });

    const largeBody = { password: 'a'.repeat(70_000) };
    assert.equal((await request('/admin/session', { method: 'POST', body: largeBody })).status, 413);
});

test('student emails stay private and only the verified student can edit their profile', {
    skip: !process.env.PACT_TEST_MONGODB_URI
}, async () => {
    const email = 'alex@example.test';
    process.env.RESEND_API_KEY = 'test-key';
    process.env.OTP_FROM_EMAIL = 'testing@example.test';
    await mongoose.connect(process.env.PACT_TEST_MONGODB_URI, {
        dbName: 'pact_test_' + randomUUID().replaceAll('-', ''),
        serverSelectionTimeoutMS: 5000
    });

    try {
        await Student.init();
        assert.equal((await request('/health')).status, 200);
        const cookie = await login();
        const created = await request('/students', {
            method: 'POST', cookie,
            body: { name: 'Alex', usn: 'A001', batch: 2026, section: 'A', email }
        });
        assert.equal(created.status, 201);
        const student = await created.json();
        assert.equal(student.email, undefined);

        const path = '/students/' + student._id;
        assert.equal((await (await request(path)).json()).email, undefined);
        const adminRoster = await (await request('/students?admin=true', { cookie })).json();
        assert.equal(adminRoster[0].email, email);
        assert.equal((await request(path, { method: 'PUT', body: { name: 'Changed' } })).status, 401);

        assert.equal((await request(path + '/send-otp', { method: 'POST' })).status, 200);
        const code = codes.get(email);
        assert.match(code, /^\d{6}$/);
        const verified = await request(path + '/verify-otp', { method: 'POST', body: { code } });
        assert.equal(verified.status, 200);
        const { token } = await verified.json();
        assert.equal((await request(path + '/verify-otp', { method: 'POST', body: { code } })).status, 401);

        const other = await Student.create({ name: 'Another student', usn: 'A002', batch: 2026, section: 'A' });
        assert.equal((await request('/students/' + other.id, {
            token, method: 'PUT', body: { linkedinUrl: 'https://www.linkedin.com/in/alex' }
        })).status, 401);

        const updated = await request(path, {
            token, method: 'PUT', body: { name: 'Changed', linkedinUrl: 'https://www.linkedin.com/in/alex' }
        });
        assert.equal(updated.status, 200);
        const profile = await updated.json();
        assert.equal(profile.name, 'Alex');
        assert.equal(profile.linkedinUrl, 'https://www.linkedin.com/in/alex');

        const avatar = new FormData();
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH3sAAAAASUVORK5CYII=', 'base64');
        avatar.append('avatar', new Blob([png], { type: 'image/png' }), 'avatar.png');
        const upload = await request(path + '/avatar', { method: 'POST', token, body: avatar });
        assert.equal(upload.status, 200);
        assert.match((await upload.json()).avatarUrl, /^data:image\/png;base64,/);

        assert.equal((await request(path, { cookie, method: 'PUT', body: { email: 'new@example.test' } })).status, 200);
        assert.equal((await request(path, { token, method: 'PUT', body: { linkedinUrl: null } })).status, 404);
    } finally {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    }
});
