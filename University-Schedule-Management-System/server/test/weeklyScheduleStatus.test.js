import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { advisingScheduleStatus } from '../src/controllers/weeklyScheduleController.js';

describe('advising weekly schedule visibility status', () => {
  it('uses the account review-ready status when the latest workflow entry is stale', () => {
    const status = advisingScheduleStatus(
      { workflowStatus: 'Ready for Student Review' },
      { toStatus: 'Change Request Pending' },
      { workflowStatus: 'Change Request Pending' }
    );

    assert.equal(status, 'Ready for Student Review');
  });

  it('uses the latest workflow status when the account has no visible schedule status', () => {
    const status = advisingScheduleStatus(
      { workflowStatus: 'Change Request Pending' },
      { toStatus: 'Final Processed' },
      { workflowStatus: 'Final Processed' }
    );

    assert.equal(status, 'Final Processed');
  });

  it('keeps the existing schedule visible while a slot-change request is pending', () => {
    const status = advisingScheduleStatus(
      { workflowStatus: 'Change Request Pending' },
      { toStatus: 'Change Request Pending' },
      { workflowStatus: 'Change Request Pending' }
    );

    assert.equal(status, 'Ready for Student Review');
  });

  it('keeps the schedule hidden while the current-term draft is still a Draft, even if the workflow log says ready', () => {
    const status = advisingScheduleStatus(
      { workflowStatus: 'Not Started', scheduleStatus: 'Draft' },
      { toStatus: 'Change Request Pending' },
      { workflowStatus: 'Change Request Pending' },
      'Draft'
    );

    assert.equal(status, 'Draft');
  });

  it('keeps the schedule visible when the current-term draft is ready', () => {
    const status = advisingScheduleStatus(
      { workflowStatus: 'Change Request Pending' },
      { toStatus: 'Change Request Pending' },
      { workflowStatus: 'Change Request Pending' },
      'Ready for Student Review'
    );

    assert.equal(status, 'Ready for Student Review');
  });

  it('keeps an advising schedule hidden when no status source says it is ready or processed', () => {
    const status = advisingScheduleStatus(
      { workflowStatus: 'Not Started' },
      { toStatus: 'Advisor Review' },
      { workflowStatus: 'Advisor Review' }
    );

    assert.equal(status, 'Advisor Review');
  });
});
