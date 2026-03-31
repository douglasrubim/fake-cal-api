import { publicEventFixture } from "./public-event.mjs";

const defaultBookerLayouts = {
	enabledLayouts: ["month_view", "week_view", "column_view"],
	defaultLayout: "month_view",
};

export function buildEventTypeForSettings() {
	return {
		...publicEventFixture,
		scheduleName: "Fake schedule",
		schedule: {
			id: 1,
			name: "Fake schedule",
			timeZone: "America/Sao_Paulo",
		},
		hashedLink: [],
		hosts: [],
		hostGroups: [],
		children: [],
		afterEventBuffer: 0,
		beforeEventBuffer: 0,
		eventName: "",
		disableCancelling: false,
		disableRescheduling: false,
		slotInterval: null,
		minimumBookingNotice: 0,
		minimumRescheduleNotice: null,
		assignAllTeamMembers: false,
		isRRWeightsEnabled: false,
		autoTranslateDescriptionEnabled: false,
		metadata: {
			...publicEventFixture.metadata,
			bookerLayouts: defaultBookerLayouts,
		},
		bookerLayouts: defaultBookerLayouts,
		workflows: [],
	};
}

export function buildEventTypeSettingsBundle() {
	return {
		eventType: buildEventTypeForSettings(),
		locationOptions: [],
		team: null,
		teamMembers: [],
		destinationCalendar: null,
	};
}
