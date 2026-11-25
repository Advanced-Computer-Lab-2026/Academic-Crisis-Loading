import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import * as authController from '../controllers/authController.js';

const router = express.Router();

// Public Auth Routes
router.post('/login', authController.login);
router.post('/register', authController.register);
router.post('/forgot-password', authController.forgotPassword);
router.post('/verify-otp', authController.verifyOtp);
router.post('/reset-password', authController.resetPassword);

// Protected Auth Routes
router.post('/logout', protect, authController.logout);
router.get('/profile', protect, authController.getProfile);

export default router;