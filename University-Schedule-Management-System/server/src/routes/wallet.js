import { Router } from 'express';
import { getWallet } from '../controllers/walletController.js';
import { walletAccess } from '../middleware/walletAccess.js';

const router = Router();

router.use(walletAccess);
router.get('/', getWallet);

export default router;
