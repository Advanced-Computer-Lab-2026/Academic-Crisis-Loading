const express = require('express');
const router = express.Router();
const scheduleController = require('../controllers/scheduleController');
const authMiddleware = require('../middleware/authMiddleware');

router.get('/processed-schedule', authMiddleware, scheduleController.getProcessedSchedule);

module.exports = router;