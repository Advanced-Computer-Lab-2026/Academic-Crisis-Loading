import { Router } from 'express';
import {
  getAllOfferings,
  getOffering,
  getOfferingsByTerm,
  publishTermOfferings,
  unpublishTermOfferings,
  createOffering,
  updateOffering,
  publishOffering,
  unpublishOffering,
  deleteOffering,
  duplicateOfferings,
  addSlot,
  updateSlot,
  deleteSlot
} from '../controllers/offeringController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

function administratorOnly(req, res, next) {
  const role = String(req.user?.role || '').replace(/_/g, '-');
  if (role !== 'administrator') {
    return res.status(403).json({ message: 'Only administrators can duplicate course offerings' });
  }
  next();
}

router.get('/', getAllOfferings);
router.get('/term/:termId', getOfferingsByTerm);
router.get('/:id', getOffering);
router.post('/duplicate', protect, administratorOnly, duplicateOfferings);

// Existing offering write routes retain their current authorization behavior.
router.post('/', createOffering);
// Requirement 27: only an Administrator publishes or unpublishes course offerings.
function administratorsPublish(req, res, next) {
  if (String(req.user?.role || '').replace(/_/g, '-') !== 'administrator') {
    return res.status(403).json({ message: 'Only administrators can publish or unpublish course offerings' });
  }
  next();
}

// Publish / unpublish every offering of an academic term at once
router.patch('/term/:termId/publish', protect, administratorsPublish, publishTermOfferings);
router.patch('/term/:termId/unpublish', protect, administratorsPublish, unpublishTermOfferings);

router.patch('/:id', updateOffering);
router.patch('/:id/publish', protect, administratorsPublish, publishOffering);
router.patch('/:id/unpublish', protect, administratorsPublish, unpublishOffering);
router.delete('/:id', deleteOffering);

// One lecture / tutorial / lab group at a time
router.post('/:id/slots', addSlot);
router.patch('/:id/slots/:slotId', updateSlot);
router.delete('/:id/slots/:slotId', deleteSlot);

export default router;