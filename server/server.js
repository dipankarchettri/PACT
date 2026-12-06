require('dotenv').config();
const mongoose = require('mongoose');
const app = require('./app');
const { startDataWorker } = require('./workers/dataWorker');

const port = process.env.PORT || 5000;

async function start() {
    if (process.env.NODE_ENV === 'production') {
        if (!process.env.MONGODB_URI || (process.env.ADMIN_PASSWORD || '').length < 16) {
            throw new Error('Production requires MONGODB_URI and an ADMIN_PASSWORD of at least 16 characters');
        }
    }
    if (process.env.TRUST_PROXY_HOPS && !/^\d+$/.test(process.env.TRUST_PROXY_HOPS)) {
        throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
    }

    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/pact');
    const worker = startDataWorker();
    const server = app.listen(port, () => console.log('PACT server listening on port ' + port));

    function shutdown() {
        worker.stop();
        const timeout = setTimeout(() => process.exit(1), 15_000);
        timeout.unref();
        server.close(async () => {
            try {
                await mongoose.disconnect();
                process.exit(0);
            } catch {
                process.exit(1);
            }
        });
    }
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
}

start().catch(error => {
    if (error instanceof mongoose.Error) console.error('PACT could not connect to MongoDB:', error.name);
    else console.error('PACT could not start:', error.message);
    process.exit(1);
});
