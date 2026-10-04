import { Router } from 'express';
import {
  getAllOfferings,
  getOffering,
  createOffering,
  updateOffering,
  publishOffering,
  deleteOffering
} from '../controllers/offeringController.js';

const router = Router();

router.get('/', getAllOfferings);
router.get('/:id', getOffering);

// TODO: protect the write routes with requireRole('administrator')
// once the auth middleware from the auth requirement is merged.
router.post('/', createOffering);
router.patch('/:id', updateOffering);
router.patch('/:id/publish', publishOffering);
router.delete('/:id', deleteOffering);

export default router;