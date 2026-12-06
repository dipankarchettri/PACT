const { createHmac, randomBytes, randomInt } = require('node:crypto');
const Student = require('../models/Student');
const { sendOTP } = require('../services/emailService');
const { startSession } = require('../middleware/access');

const secret = randomBytes(32);
const cooldown = 60 * 1000;
const lifetime = 10 * 60 * 1000;

function hashCode(id, code) {
    return createHmac('sha256', secret).update(id + ':' + code).digest('hex');
}

async function requestCode(req, res, next) {
    try {
        if (!process.env.RESEND_API_KEY || !process.env.OTP_FROM_EMAIL) {
            return res.status(503).json({ error: 'Email verification is unavailable. Contact your administrator.' });
        }

        const id = req.params.id;
        const code = String(randomInt(100000, 1000000));
        const otp = hashCode(id, code);
        const now = Date.now();
        const student = await Student.findOneAndUpdate({
            _id: id,
            email: { $type: 'string', $ne: '' },
            $or: [{ otpRequestedAt: { $exists: false } }, { otpRequestedAt: { $lte: new Date(now - cooldown) } }]
        }, {
            $set: {
                otp,
                otpExpires: new Date(now + lifetime),
                otpRequestedAt: new Date(now),
                otpAttemptsLeft: 5
            }
        }).select('+email');

        if (student && !(await sendOTP(student.email, code))) {
            await Student.updateOne({ _id: id, otp }, { $unset: { otp: '', otpExpires: '', otpAttemptsLeft: '' } });
            return res.status(502).json({ error: 'Could not send a code. Try again in one minute.' });
        }

        res.json({ message: 'If this profile has a registered email, a code will arrive shortly. Wait one minute before requesting another.' });
    } catch (error) {
        next(error);
    }
}

async function verifyCode(req, res, next) {
    try {
        const { code } = req.body || {};
        if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
            return res.status(400).json({ error: 'Enter the six-digit code' });
        }

        const studentId = req.params.id;
        const otp = hashCode(studentId, code);
        const challenge = {
            _id: studentId,
            otpExpires: { $gt: new Date() },
            otpAttemptsLeft: { $gt: 0 }
        };

        const student = await Student.findOneAndUpdate(
            { ...challenge, otp },
            { $unset: { otp: '', otpExpires: '', otpAttemptsLeft: '' } }
        ).select('+email');

        if (!student) {
            await Student.updateOne(
                { ...challenge, otp: { $exists: true, $ne: otp } },
                { $inc: { otpAttemptsLeft: -1 } }
            );
            return res.status(401).json({ error: 'Code is invalid or expired. Request a new code if needed.' });
        }

        const token = startSession({ role: 'student', studentId, email: student.email }, 15 * 60 * 1000);
        if (!token) return res.status(503).json({ error: 'Please try again later' });
        res.json({ token });
    } catch (error) {
        next(error);
    }
}

module.exports = { requestCode, verifyCode };
