'use strict';

/* global describe, it */

const { expect } = require('chai');
const { PREFIX, alarmActive, washerEvents } = require('./notifications');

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
});

describe('notifications: washerEvents', () => {
	it('raises nothing on the first snapshot of each field', () => {
		expect(washerEvents({}, { progress: 'None', kidsLock: 'Ready', alarmActive: false })).to.deep.equal([]);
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
});
