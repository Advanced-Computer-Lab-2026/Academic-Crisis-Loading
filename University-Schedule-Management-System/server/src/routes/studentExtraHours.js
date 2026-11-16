import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { getMyExtraHoursPaymentHistory } from '../controllers/studentExtraHoursHistoryController.js';
import { getExtraHoursRequestHistory, listExtraHoursRequestHistories } from '../controllers/extraHoursRequestHistoryController.js';
import { paySemesterFromWallet, deferSemester, startSemesterCardCheckout, confirmSemesterCardPayment,
  cancelSemesterCardCheckout, getSemesterReceipt, requireSemesterPayment } from '../controllers/semesterExtraHoursController.js';
import {
  cancelStripeExtraHoursCheckout,
  confirmStripeExtraHoursPayment,
  getMyApprovedExtraHoursRequests,
  getMyExtraHoursCourseReceipt
} from '../controllers/studentExtraHoursController.js';

const router = Router();

router.get('/me', protect, getMyApprovedExtraHoursRequests);
router.get('/me/payment-history', protect, getMyExtraHoursPaymentHistory);
router.get('/history', protect, listExtraHoursRequestHistories);
router.get('/:requestId/history', protect, getExtraHoursRequestHistory);
router.get('/semester-payments/:paymentId/receipt', protect, getSemesterReceipt);
router.post('/semester-payments/:paymentId/stripe-confirm', protect, confirmSemesterCardPayment);
router.post('/semester-payments/:paymentId/stripe-cancel', protect, cancelSemesterCardCheckout);
router.post('/:requestId/pay-wallet', protect, paySemesterFromWallet);
router.post('/:requestId/next-installment', protect, deferSemester);
router.post('/:requestId/stripe-checkout', protect, startSemesterCardCheckout);
router.get('/:requestId/courses/:courseIndex/receipt', protect, getMyExtraHoursCourseReceipt);
router.post('/:requestId/courses/:courseIndex/next-installment', protect, requireSemesterPayment);
router.post('/:requestId/courses/:courseIndex/pay-wallet', protect, requireSemesterPayment);
router.post('/:requestId/courses/:courseIndex/stripe-checkout', protect, requireSemesterPayment);
router.post('/:requestId/courses/:courseIndex/stripe-confirm', protect, confirmStripeExtraHoursPayment);
router.post('/:requestId/courses/:courseIndex/stripe-cancel', protect, cancelStripeExtraHoursCheckout);

export default router;
