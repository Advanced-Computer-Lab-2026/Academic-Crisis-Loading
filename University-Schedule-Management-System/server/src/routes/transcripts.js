import { Router } from 'express';
import { getTranscript, getTranscriptYears } from '../controllers/transcriptController.js';
import { transcriptAccess } from '../middleware/transcriptAccess.js';

const router = Router();

router.use(transcriptAccess);
router.get('/years', getTranscriptYears);
router.get('/', getTranscript);

export default router;
