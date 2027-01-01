'use strict';

/* global describe, it */

const { expect } = require('chai');
const { PREFIX, RUNNING_PHASES, alarmActive, washerEvents } = require('./notifications');

describe('notifications: alarmActive', () => {
	it('is false for an empty representation', () => {
		expect(alarmActive({})).to.equal(false);
		expect(alarmActive(null)).to.equal(false);
		expect(alarmActive(undefined)).to.equal(false);
	});
	it('is false when the items list is empty', () => {
		expect(alarmActive({ [`${PREFIX}items`]: [] })).to.equal(false);
	});
	it('is true when at least one alarm item is reported', () => {
		expect(alarmActive({ [`${PREFIX}items`]: [{ alarmType: 'leak' }] })).to.equal(true);
	});
	it('ignores the hints of the device type, but not a fault next to them', () => {
		const item = (/** @type {string} */ code) => ({ [`${PREFIX}code`]: code });
		const hints = ['SaltA_Empty', 'DoorA_Opened'];
		const reported = [item('SaltA_Empty'), item('DoorA_Opened')];
		expect(alarmActive({ [`${PREFIX}items`]: reported }, hints)).to.equal(false);
		expect(alarmActive({ [`${PREFIX}items`]: [...reported, item('4C')] }, hints)).to.equal(true);
		expect(alarmActive({ [`${PREFIX}items`]: reported })).to.equal(true);
	});
});

describe('notifications: washerEvents', () => {
	it('raises nothing on the first snapshot of each field', () => {
		expect(washerEvents({}, { progress: 'None', kidsLock: 'Ready', alarmActive: false })).to.deep.equal([]);
	});

	it('raises "programStarted" with the runtime when a cycle leaves idle', () => {
		const events = washerEvents({ progress: 'None' }, { progress: 'Wash', remainingTime: '01:12' });
		expect(events).to.deep.equal([{ category: 'programStarted', value: '01:12' }]);
	});

	it('raises "programStarted" when a dishwasher starts with draining or pre-washing', () => {
		for (const progress of ['Predrain', 'Prewash']) {
			expect(washerEvents({ progress: 'None' }, { progress }).map(e => e.category)).to.deep.equal(['programStarted']);
		}
	});

	it('does not raise "programStarted" on the first snapshot or a pause/resume', () => {
		// first snapshot (prev.progress undefined) only seeds
		expect(washerEvents({}, { progress: 'Wash' })).to.deep.equal([]);
		// a transition that does not start from idle (e.g. Wash -> Rinse) is not a start
		expect(washerEvents({ progress: 'Wash' }, { progress: 'Rinse' })).to.deep.equal([]);
	});

	it('raises "programFinished" when progress reaches Finish', () => {
		const events = washerEvents({ progress: 'Spin' }, { progress: 'Finish' });
		expect(events).to.deep.equal([{ category: 'programFinished' }]);
	});

	it('does not raise "programFinished" twice for a staying Finish', () => {
		expect(washerEvents({ progress: 'Finish' }, { progress: 'Finish' })).to.deep.equal([]);
	});

	it('raises "deviceFault" only on the transition to an active fault', () => {
		expect(washerEvents({ alarmActive: false }, { alarmActive: true })).to.deep.equal([
			{ category: 'deviceFault' },
		]);
		expect(washerEvents({ alarmActive: true }, { alarmActive: true })).to.deep.equal([]);
		expect(washerEvents({ alarmActive: true }, { alarmActive: false })).to.deep.equal([]);
	});

	it('raises "childLock" with the new value when the child lock changes', () => {
		expect(washerEvents({ kidsLock: 'Ready' }, { kidsLock: 'Run' })).to.deep.equal([
			{ category: 'childLock', value: 'Run' },
		]);
		expect(washerEvents({ kidsLock: 'Ready' }, { kidsLock: 'Ready' })).to.deep.equal([]);
	});

	it('can raise several events at once', () => {
		const events = washerEvents(
			{ progress: 'Spin', kidsLock: 'Ready', alarmActive: false },
			{ progress: 'Finish', kidsLock: 'Run', alarmActive: true },
		);
		expect(events.map(e => e.category).sort()).to.deep.equal(['childLock', 'deviceFault', 'programFinished']);
	});

	it('treats the mid-cycle phases as running', () => {
		expect(RUNNING_PHASES.has('Wash')).to.equal(true);
		expect(RUNNING_PHASES.has('None')).to.equal(false);
		expect(RUNNING_PHASES.has('Finish')).to.equal(false);
	});
});
