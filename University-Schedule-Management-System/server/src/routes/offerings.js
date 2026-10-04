import { Router } from 'express';
import {
  getAllOfferings,
  getOffering,
  getOfferingsByTerm,
  createOffering,
  updateOffering,
  publishOffering,
  unpublishOffering,
  deleteOffering,
  addSlot,
  updateSlot,
  deleteSlot
} from '../controllers/offeringController.js';

const router = Router();

router.get('/', getAllOfferings);
router.get('/term/:termId', getOfferingsByTerm);
router.get('/:id', getOffering);

// TODO: protect the write routes with requireRole('administrator')
// once the auth middleware from the auth requirement is merged.
router.post('/', createOffering);
router.patch('/:id', updateOffering);
router.patch('/:id/publish', publishOffering);
router.patch('/:id/unpublish', unpublishOffering);
router.delete('/:id', deleteOffering);

// One lecture / tutorial / lab group at a time
router.post('/:id/slots', addSlot);
router.patch('/:id/slots/:slotId', updateSlot);
router.delete('/:id/slots/:slotId', deleteSlot);

export default router;