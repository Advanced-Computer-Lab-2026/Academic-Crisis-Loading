import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getMyExtraHoursPaymentHistory } from '../controllers/studentExtraHoursHistoryController.js';
import { getExtraHoursRequestHistory, listExtraHoursRequestHistories } from '../controllers/extraHoursRequestHistoryController.js';
import {
  cancelStripeExtraHoursCheckout,
  confirmStripeExtraHoursPayment,
  deferApprovedExtraHoursCourse,
  getMyApprovedExtraHoursRequests,
  getMyExtraHoursCourseReceipt,
  payApprovedExtraHoursCourseFromWallet,
  startStripeExtraHoursCheckout
} from '../controllers/studentExtraHoursController.js';

const router = Router();

router.get('/me', protect, getMyApprovedExtraHoursRequests);
router.get('/me/payment-history', protect, getMyExtraHoursPaymentHistory);
router.get('/history', protect, listExtraHoursRequestHistories);
router.get('/:requestId/history', protect, getExtraHoursRequestHistory);
router.get('/:requestId/courses/:courseIndex/receipt', protect, getMyExtraHoursCourseReceipt);
router.post('/:requestId/courses/:courseIndex/next-installment', protect, deferApprovedExtraHoursCourse);
router.post('/:requestId/courses/:courseIndex/pay-wallet', protect, payApprovedExtraHoursCourseFromWallet);
router.post('/:requestId/courses/:courseIndex/stripe-checkout', protect, startStripeExtraHoursCheckout);
router.post('/:requestId/courses/:courseIndex/stripe-confirm', protect, confirmStripeExtraHoursPayment);
router.post('/:requestId/courses/:courseIndex/stripe-cancel', protect, cancelStripeExtraHoursCheckout);

export default router;
