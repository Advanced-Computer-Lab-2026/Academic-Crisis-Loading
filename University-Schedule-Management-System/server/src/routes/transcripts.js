import { Router } from 'express';
import {
  downloadAllTranscriptsPdf,
  getAllTranscriptYears,
  getAllTranscripts,
  getTranscript,
  getTranscriptYears
} from '../controllers/transcriptController.js';
import { staffTranscriptAccess, transcriptAccess } from '../middleware/transcriptAccess.js';

const router = Router();

router.get('/all/years', transcriptAccess, staffTranscriptAccess, getAllTranscriptYears);
router.get('/all/pdf', transcriptAccess, staffTranscriptAccess, downloadAllTranscriptsPdf);
router.get('/all', transcriptAccess, staffTranscriptAccess, getAllTranscripts);
router.get('/years', transcriptAccess, getTranscriptYears);
router.get('/', transcriptAccess, getTranscript);

export default router;
