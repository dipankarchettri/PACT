const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { isAdmin, requireAdmin, requireProfileEditor, limitRequests } = require('../middleware/access');
const { requestCode, verifyCode } = require('./studentVerification');
const Student = require('../models/Student');
const { fetchLeetCodeStats, verifyLeetCodeUsername } = require('../services/leetcodeService');
const { fetchGitHubStats, verifyGitHubUsername } = require('../services/githubService');

const profileFields = ['githubUsername', 'leetcodeUsername', 'linkedinUrl'];
const adminFields = ['name', 'usn', 'section', 'batch', 'email', ...profileFields];

router.param('id', (req, res, next, id) => {
    if (!mongoose.isObjectIdOrHexString(id) || id !== id.toLowerCase()) {
        return res.status(400).json({ error: 'Invalid student ID' });
    }
    next();
});

function editableFields(body, fields) {
    const values = Object.fromEntries(fields.filter(field => Object.hasOwn(body, field)).map(field => [field, body[field]]));
    if (typeof values.email === 'string') values.email = values.email.trim();
    return values;
}

function studentFilter(req) {
    const filter = { _id: req.params.id };
    if (req.studentSession) filter.email = req.studentSession.email;
    return filter;
}

/**
 * GET /api/students
 * Get all students with optional filters
 */
router.get('/', async (req, res) => {
    try {
        const { batch, section, search, trackedOnly, admin } = req.query;
        if (admin === 'true' && !isAdmin(req)) {
            return res.status(401).json({ error: 'Admin sign-in required' });
        }
        if ([batch, section, search].some(value => value !== undefined && typeof value !== 'string')
            || (batch && !/^\d{4}$/.test(batch)) || (search && search.length > 100)) {
            return res.status(400).json({ error: 'Invalid student filters' });
        }

        const filters = [];
        if (batch) filters.push({ batch: Number(batch) });
        if (section) filters.push({ section });
        if (trackedOnly === 'true') {
            filters.push({
                $or: [
                    { githubUsername: { $type: 'string', $gt: '' } },
                    { leetcodeUsername: { $type: 'string', $gt: '' } }
                ]
            });
        }
        if (search) {
            const term = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            filters.push({ $or: [{ name: { $regex: term, $options: 'i' } }, { usn: { $regex: term, $options: 'i' } }] });
        }

        const studentsQuery = Student.find(filters.length ? { $and: filters } : {}).sort({ performanceScore: -1 });
        if (admin === 'true') studentsQuery.select('+email');

        const students = await studentsQuery;
        res.json(students);
    } catch (error) {
        console.error('Error fetching students:', error);
        res.status(500).json({ error: 'Failed to fetch students' });
    }
});

/**
 * GET /api/students/:id
 * Get single student by ID
 */
router.get('/:id', async (req, res) => {
    try {
        const student = await Student.findById(req.params.id);

        if (!student) {
            return res.status(404).json({ error: 'Student not found' });
        }

        res.json(student);
    } catch (error) {
        console.error('Error fetching student:', error);
        res.status(500).json({ error: 'Failed to fetch student' });
    }
});

router.post('/:id/send-otp', limitRequests('otp-send', 20, 10 * 60_000), requestCode);
router.post('/:id/verify-otp', limitRequests('otp-verify', 40, 10 * 60_000), verifyCode);

/**
 * POST /api/students
 * Create new student with username validation
 */
router.post('/', requireAdmin, async (req, res) => {
    try {
        const fields = editableFields(req.body || {}, adminFields);
        const { name, usn, section, batch, githubUsername, leetcodeUsername } = fields;
        if (!name || !usn || !section || !batch) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        // Verify platform usernames
        const validationErrors = [];

        if (githubUsername) {
            const isValid = await verifyGitHubUsername(githubUsername);
            if (!isValid) {
                validationErrors.push(`GitHub username '${githubUsername}' not found`);
            }
        }

        if (leetcodeUsername) {
            const isValid = await verifyLeetCodeUsername(leetcodeUsername);
            if (!isValid) {
                validationErrors.push(`LeetCode username '${leetcodeUsername}' not found`);
            }
        }



        if (validationErrors.length > 0) {
            return res.status(400).json({
                error: 'Username validation failed',
                details: validationErrors
            });
        }

        // Create new student
        if (fields.email === null || fields.email === '') delete fields.email;
        const student = new Student(fields);

        await student.save();

        // Fetch initial data in background (don't wait)
        fetchStudentData(student._id).catch(err => {
            console.error('Error fetching initial data:', err);
        });

        const response = student.toObject();
        delete response.email;
        res.status(201).json(response);
    } catch (error) {
        console.error('Could not create student:', error.name);

        if (error.code === 11000) {
            return res.status(409).json({ error: 'This USN or email is already registered' });
        }

        if (error.name === 'ValidationError') return res.status(400).json({ error: 'Invalid student information' });
        res.status(500).json({ error: 'Failed to create student' });
    }
});

/**
 * PUT /api/students/:id
 * Update student information
 */
router.put('/:id', requireProfileEditor, async (req, res) => {
    try {
        const fields = editableFields(req.body || {}, req.studentSession ? profileFields : adminFields);
        if (!Object.keys(fields).length) {
            return res.status(400).json({ error: 'No editable fields provided' });
        }
        const { githubUsername, leetcodeUsername } = fields;

        // Verify platform usernames if they are being updated
        const validationErrors = [];

        if (githubUsername) {
            // Check if it's different from potentially existing one, or just verify always
            // Verifying always is safer for data integrity
            const isValid = await verifyGitHubUsername(githubUsername);
            if (!isValid) {
                validationErrors.push(`GitHub username '${githubUsername}' not found`);
            }
        }

        if (leetcodeUsername) {
            const isValid = await verifyLeetCodeUsername(leetcodeUsername);
            if (!isValid) {
                validationErrors.push(`LeetCode username '${leetcodeUsername}' not found`);
            }
        }

        if (validationErrors.length > 0) {
            return res.status(400).json({
                error: 'Username validation failed',
                details: validationErrors
            });
        }

        const update = { $set: fields };
        if (Object.hasOwn(fields, 'email')) {
            update.$unset = { otp: '', otpExpires: '', otpRequestedAt: '', otpAttemptsLeft: '' };
            if (!fields.email) {
                delete fields.email;
                update.$unset.email = '';
            }
        }

        const student = await Student.findOneAndUpdate(
            studentFilter(req),
            update,
            { new: true, runValidators: true }
        );

        if (!student) {
            return res.status(404).json({ error: 'Student not found' });
        }

        // Fetch fresh data if usernames changed (checking body keys is a rough proxy but safe)
        if (githubUsername || leetcodeUsername) {
            fetchStudentData(student._id).catch(err => {
                console.error('Error fetching initial data after update:', err);
            });
        }

        res.json(student);
    } catch (error) {
        console.error('Could not update student:', error.name);

        if (error.code === 11000) {
            return res.status(409).json({ error: 'This USN or email is already registered' });
        }

        if (error.name === 'ValidationError' || error.name === 'CastError') {
            return res.status(400).json({ error: 'Invalid student information' });
        }
        res.status(500).json({ error: 'Failed to update student' });
    }
});

/**
 * DELETE /api/students/:id
 * Delete student
 */
router.delete('/:id', requireAdmin, async (req, res) => {
    try {
        const student = await Student.findByIdAndDelete(req.params.id);

        if (!student) {
            return res.status(404).json({ error: 'Student not found' });
        }

        res.json({ message: 'Student deleted successfully' });
    } catch (error) {
        console.error('Error deleting student:', error);
        res.status(500).json({ error: 'Failed to delete student' });
    }
});

/**
 * POST /api/students/refresh-all
 * Trigger data refresh for all tracked students
 */
router.post('/refresh-all', requireAdmin, limitRequests('refresh-all', 2, 60_000), async (req, res) => {
    try {
        // Find all students with at least one linked account
        const students = await Student.find({
            $or: [
                { githubUsername: { $exists: true, $gt: '' } },
                { leetcodeUsername: { $exists: true, $gt: '' } }
            ]
        });

        console.log(`Starting bulk refresh for ${students.length} students...`);

        // Process in batches to avoid overwhelming APIs
        const BATCH_SIZE = 5;
        let successCount = 0;

        for (let i = 0; i < students.length; i += BATCH_SIZE) {
            const batch = students.slice(i, i + BATCH_SIZE);
            await Promise.all(batch.map(async (student) => {
                try {
                    await fetchStudentData(student._id);
                    successCount++;
                } catch (err) {
                    console.error(`Failed to refresh ${student.name}:`, err.message);
                }
            }));
        }

        res.json({
            message: 'Bulk refresh completed',
            total: students.length,
            updated: successCount
        });
    } catch (error) {
        console.error('Error in bulk refresh:', error);
        res.status(500).json({ error: 'Failed to refresh data' });
    }
});

/**
 * POST /api/students/:id/refresh
 * Manually trigger data refresh for a student
 */
router.post('/:id/refresh', requireAdmin, limitRequests('refresh', 20, 60_000), async (req, res) => {
    try {
        const student = await Student.findById(req.params.id);

        if (!student) {
            return res.status(404).json({ error: 'Student not found' });
        }

        // Fetch fresh data
        await fetchStudentData(student._id);

        // Get updated student
        const updatedStudent = await Student.findById(student._id);
        res.json(updatedStudent);
    } catch (error) {
        console.error('Error refreshing student data:', error);
        res.status(500).json({ error: 'Failed to refresh student data' });
    }
});

const multer = require('multer');

// Configure Multer for memory storage
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 }
});

function imageType(buffer) {
    if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
    if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
    if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    return null;
}

router.post('/:id/avatar', requireProfileEditor, limitRequests('avatar', 10, 60_000), upload.single('avatar'), async (req, res, next) => {
    try {
        const mimeType = req.file && imageType(req.file.buffer);
        if (!mimeType) return res.status(400).json({ error: 'Choose a PNG, JPEG, or WebP image' });

        const avatarUrl = 'data:' + mimeType + ';base64,' + req.file.buffer.toString('base64');
        const result = await Student.updateOne(studentFilter(req), { $set: { avatarUrl } });
        if (!result.matchedCount) return res.status(404).json({ error: 'Student not found' });
        res.json({ message: 'Avatar updated successfully', avatarUrl });
    } catch (error) {
        next(error);
    }
});

/**
 * Helper to fetch and update student data (LeetCode + GitHub)
 */
const fetchStudentData = async (studentId) => {
    try {
        const student = await Student.findById(studentId);
        if (!student) throw new Error('Student not found');

        console.log(`Refreshing data for ${student.name}...`);

        // 1. Fetch LeetCode Stats
        if (student.leetcodeUsername) {
            const leetcodeStats = await fetchLeetCodeStats(student.leetcodeUsername);
            if (leetcodeStats) {
                student.leetcodeStats = leetcodeStats;
            }
        }

        // 2. Fetch GitHub Stats
        if (student.githubUsername) {
            const githubStats = await fetchGitHubStats(student.githubUsername);
            if (githubStats) {
                student.githubStats = githubStats;
            }
        }

        student.lastUpdated = Date.now();
        await student.save();
        console.log(`Data updated for ${student.name}`);
        return student;
    } catch (error) {
        console.error(`Error in fetchStudentData for ID ${studentId}:`, error);
        throw error;
    }
};

module.exports = router;
