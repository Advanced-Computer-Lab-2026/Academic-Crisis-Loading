import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  cancelStripeExtraHoursCheckout,
  confirmStripeExtraHoursPayment,
  deferApprovedExtraHoursCourse,
  getMyApprovedExtraHoursRequests,
  payApprovedExtraHoursCourseFromWallet,
  startStripeExtraHoursCheckout
} from '../controllers/studentExtraHoursController.js';

const router = Router();

router.get('/me', protect, getMyApprovedExtraHoursRequests);
router.post('/:requestId/courses/:courseIndex/next-installment', protect, deferApprovedExtraHoursCourse);
router.post('/:requestId/courses/:courseIndex/pay-wallet', protect, payApprovedExtraHoursCourseFromWallet);
router.post('/:requestId/courses/:courseIndex/stripe-checkout', protect, startStripeExtraHoursCheckout);
router.post('/:requestId/courses/:courseIndex/stripe-confirm', protect, confirmStripeExtraHoursPayment);
router.post('/:requestId/courses/:courseIndex/stripe-cancel', protect, cancelStripeExtraHoursCheckout);

export default router;
