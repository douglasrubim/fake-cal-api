import http from "node:http";
import { buildEventTypeSettingsBundle } from "./fixtures/event-type-settings.mjs";
import { publicEventFixture } from "./fixtures/public-event.mjs";

const PORT = Number(process.env.FAKE_CAL_API_PORT || 8787);

const cors = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Headers": "*",
	"Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
};

function json(res, status, body) {
	res.writeHead(status, { "Content-Type": "application/json", ...cors });
	res.end(JSON.stringify(body));
}

function ok(data) {
	return { status: "success", data };
}

function readBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		req.on("data", (c) => chunks.push(c));
		req.on("end", () => {
			const raw = Buffer.concat(chunks).toString("utf8");
			if (!raw) return resolve(null);
			try {
				resolve(JSON.parse(raw));
			} catch (e) {
				reject(e);
			}
		});
		req.on("error", reject);
	});
}

function stripV2(pathname) {
	if (!pathname.startsWith("/v2")) return null;
	const p = pathname.slice(3) || "/";
	return p.startsWith("/") ? p : `/${p}`;
}

const listEventTypeRow = {
	id: 9001,
	title: "Fake local event",
	slug: "appointment",
	length: 30,
	username: "medstation",
	team: null,
};

const daySlot = () => ({
	start: "1970-01-01T13:00:00.000Z",
	end: "1970-01-01T21:00:00.000Z",
});

const scheduleRow = {
	id: 1,
	name: "Fake schedule",
	timeZone: "America/Sao_Paulo",
	availability: [
		[],
		[daySlot()],
		[daySlot()],
		[daySlot()],
		[daySlot()],
		[daySlot()],
		[],
	],
	isDefault: true,
	isLastSchedule: true,
	workingHours: [],
	dateOverrides: [],
	schedule: [
		{
			days: [1, 2, 3, 4, 5],
			startTime: "1970-01-01T13:00:00.000Z",
			endTime: "1970-01-01T21:00:00.000Z",
		},
	],
};

let v2Schedules = [
	{
		id: "1",
		name: "Default schedule",
		isDefault: true,
		timeZone: "America/New_York",
		disabled: false,
	},
];

const oooEntries = [];

const defaultAvailability = [
	{ days: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00" },
];

function fullSchedulePayload(idSeg) {
	const idNum = Number.parseInt(String(idSeg), 10);
	const id = Number.isFinite(idNum) ? idNum : idSeg;
	const row = v2Schedules.find((s) => String(s.id) === String(idSeg));
	if (!row) {
		return {
			id,
			name: "Schedule",
			isDefault: false,
			timeZone: "America/New_York",
			availability: [...defaultAvailability],
			dateOverrides: [],
			disabled: false,
		};
	}
	return {
		...row,
		id,
		name: row.name ?? "Schedule",
		isDefault: row.isDefault ?? false,
		timeZone: row.timeZone ?? "America/New_York",
		availability: row.availability ?? [...defaultAvailability],
		dateOverrides: row.dateOverrides ?? [],
		disabled: row.disabled ?? false,
	};
}

function buildFakeAvailableSlots() {
	const slots = {};
	const start = new Date();
	start.setUTCHours(0, 0, 0, 0);
	for (let i = 0; i < 42; i++) {
		const d = new Date(start);
		d.setUTCDate(d.getUTCDate() + i);
		const key = d.toISOString().slice(0, 10);
		slots[key] = [
			{ time: `${key}T13:00:00.000Z`, userIds: [1] },
			{ time: `${key}T15:00:00.000Z`, userIds: [1] },
		];
	}
	return { slots };
}

const server = http.createServer(async (req, res) => {
	if (req.method === "OPTIONS") {
		res.writeHead(204, cors);
		res.end();
		return;
	}

	const host = `http://${req.headers.host || "127.0.0.1"}`;
	let url;
	try {
		url = new URL(req.url || "/", host);
	} catch {
		json(res, 400, { status: "error", error: { message: "Bad URL" } });
		return;
	}

	const sub = stripV2(url.pathname);
	if (sub === null) {
		json(res, 404, { status: "error", error: { message: "Use /v2 prefix" } });
		return;
	}

	const method = req.method || "GET";

	if (method === "GET" && sub === "/fake-oauth/refresh") {
		json(res, 200, { accessToken: "fake-access-token-refreshed" });
		return;
	}

	const mClient = sub.match(/^\/atoms\/auth\/oauth2\/clients\/([^/]+)$/);
	if (method === "GET" && mClient) {
		json(res, 200, ok({ clientId: mClient[1], organizationId: 1 }));
		return;
	}

	const mAccess = sub.match(/^\/provider\/([^/]+)\/access-token$/);
	if (method === "GET" && mAccess) {
		json(res, 200, ok({}));
		return;
	}

	if (sub === "/me" && (method === "GET" || method === "PATCH")) {
		json(
			res,
			200,
			ok({
				id: 1,
				organizationId: 1,
				timeZone: "America/Sao_Paulo",
				name: "Fake User",
				email: "fake@local.test",
				weekStart: "Sunday",
				timeFormat: 12,
			}),
		);
		return;
	}

	const mOrgTeamsMe = sub.match(/^\/organizations\/([^/]+)\/teams\/me$/);
	if (method === "GET" && mOrgTeamsMe) {
		json(
			res,
			200,
			ok([
				{
					id: 1,
					slug: "fake-team",
					name: "Fake Team",
					role: "OWNER",
				},
			]),
		);
		return;
	}

	const mSchedDup = sub.match(/^\/schedules\/([^/]+)\/duplicate$/);
	if (method === "PATCH" && mSchedDup) {
		const srcId = mSchedDup[1];
		const src = v2Schedules.find((s) => s.id === srcId);
		const maxId = v2Schedules.reduce((m, s) => {
			const n = Number.parseInt(String(s.id), 10);
			return Number.isFinite(n) && n > m ? n : m;
		}, 0);
		const copy = {
			id: String(maxId + 1),
			name: src ? `${src.name} (copy)` : "New schedule",
			isDefault: false,
			timeZone: src?.timeZone ?? "America/New_York",
			disabled: false,
		};
		v2Schedules.push(copy);
		json(res, 200, ok(copy));
		return;
	}

	const mSchedById = sub.match(/^\/schedules\/([^/]+)$/);
	if (mSchedById) {
		const idSeg = mSchedById[1];
		const idNum = Number.parseInt(String(idSeg), 10);
		const resolvedId = Number.isFinite(idNum) ? idNum : idSeg;
		if (method === "GET") {
			json(res, 200, ok(fullSchedulePayload(idSeg)));
			return;
		}
		if (method === "PUT") {
			let body;
			try {
				body = await readBody(req);
			} catch {
				json(res, 400, { status: "error", error: { message: "Invalid JSON" } });
				return;
			}
			const idx = v2Schedules.findIndex((s) => String(s.id) === String(idSeg));
			if (idx === -1) {
				json(res, 404, {
					status: "error",
					error: { message: "Schedule not found" },
				});
				return;
			}
			const updated = {
				...fullSchedulePayload(idSeg),
				...(body && typeof body === "object" ? body : {}),
				id: resolvedId,
			};
			v2Schedules[idx] = { ...updated, id: String(idSeg) };
			json(res, 200, ok(updated));
			return;
		}
		if (method === "PATCH") {
			let body;
			try {
				body = await readBody(req);
			} catch {
				json(res, 400, { status: "error", error: { message: "Invalid JSON" } });
				return;
			}
			if (typeof body?.disabled !== "boolean") {
				json(res, 400, {
					status: "error",
					error: { message: "Expected body { disabled: boolean }" },
				});
				return;
			}
			const idx = v2Schedules.findIndex((s) => String(s.id) === String(idSeg));
			if (idx === -1) {
				json(res, 404, {
					status: "error",
					error: { message: "Schedule not found" },
				});
				return;
			}
			v2Schedules[idx] = { ...v2Schedules[idx], disabled: body.disabled };
			json(res, 200, ok(fullSchedulePayload(idSeg)));
			return;
		}
		if (method === "DELETE") {
			v2Schedules = v2Schedules.filter((s) => String(s.id) !== String(idSeg));
			json(res, 200, ok({ id: idSeg }));
			return;
		}
	}

	if (method === "GET" && sub === "/ooo") {
		json(res, 200, ok([...oooEntries]));
		return;
	}

	if (method === "POST" && sub === "/ooo") {
		let body;
		try {
			body = await readBody(req);
		} catch {
			json(res, 400, { status: "error", error: { message: "Invalid JSON" } });
			return;
		}
		const nextId = String(
			oooEntries.reduce((m, e) => {
				const n = Number.parseInt(String(e.id), 10);
				return Number.isFinite(n) && n > m ? n : m;
			}, 0) + 1,
		);
		const row = {
			id: nextId,
			start: body?.start,
			end: body?.end,
			reason: body?.reason,
		};
		oooEntries.push(row);
		json(res, 200, ok(row));
		return;
	}

	if (method === "POST" && sub === "/schedules") {
		let body;
		try {
			body = await readBody(req);
		} catch {
			json(res, 400, { status: "error", error: { message: "Invalid JSON" } });
			return;
		}
		const maxId = v2Schedules.reduce((m, s) => {
			const n = Number.parseInt(String(s.id), 10);
			return Number.isFinite(n) && n > m ? n : m;
		}, 0);
		const row = {
			id: String(maxId + 1),
			name: body?.name ?? "New schedule",
			isDefault: false,
			timeZone: body?.timeZone ?? "America/New_York",
			disabled: false,
		};
		v2Schedules.push(row);
		json(res, 200, ok(row));
		return;
	}

	if (method === "GET" && sub === "/schedules") {
		json(res, 200, ok([...v2Schedules]));
		return;
	}

	if (method === "GET" && sub === "/timezones") {
		json(
			res,
			200,
			ok([
				{ city: "São Paulo", timezone: "America/Sao_Paulo" },
				{ city: "New York", timezone: "America/New_York" },
				{ city: "London", timezone: "Europe/London" },
				{ city: "UTC", timezone: "UTC" },
			]),
		);
		return;
	}

	if (method === "GET" && sub === "/atoms/emails/verified-emails") {
		json(res, 200, ok(["fake@local.test"]));
		return;
	}

	if (method === "POST" && sub === "/atoms/emails/verified-emails") {
		json(res, 200, ok({}));
		return;
	}

	const mEventTypeApp = sub.match(/^\/atoms\/event-types-app\/([^/]+)$/);
	if (method === "GET" && mEventTypeApp) {
		const appSlug = mEventTypeApp[1];
		const installType = appSlug === "stripe" ? "stripepayment" : appSlug;
		json(
			res,
			200,
			ok({
				app: {
					slug: appSlug,
					type: installType,
					name: appSlug.charAt(0).toUpperCase() + appSlug.slice(1),
					description: "Fake app integration for local demo",
					logo: "/app-store/stripe/icon.png",
					categories: ["Payment"],
					userCredentialIds: [1],
				},
			}),
		);
		return;
	}

	if (method === "GET" && sub === "/atoms/event-types") {
		json(res, 200, ok({ eventTypes: [listEventTypeRow] }));
		return;
	}

	if (method === "GET" && sub === "/atoms/event-types/list-with-team") {
		json(res, 200, ok([listEventTypeRow]));
		return;
	}

	const mEventTypeById = sub.match(/^\/atoms\/event-types\/([^/]+)$/);
	if (mEventTypeById) {
		const idSeg = mEventTypeById[1];
		if (method === "GET") {
			json(res, 200, ok(buildEventTypeSettingsBundle()));
			return;
		}
		if (method === "PATCH") {
			let body;
			try {
				body = await readBody(req);
			} catch {
				json(res, 400, { status: "error", error: { message: "Invalid JSON" } });
				return;
			}
			const base = buildEventTypeSettingsBundle();
			const idNum = Number(idSeg);
			json(
				res,
				200,
				ok({
					...base.eventType,
					...body,
					id: Number.isFinite(idNum) ? idNum : base.eventType.id,
				}),
			);
			return;
		}
	}

	const mPublic = sub.match(/^\/atoms\/event-types\/([^/]+)\/public$/);
	if (method === "GET" && mPublic) {
		const slug = mPublic[1];
		const data = {
			...publicEventFixture,
			slug,
		};
		json(res, 200, ok(data));
		return;
	}

	if (method === "GET" && sub === "/slots/available") {
		json(res, 200, ok(buildFakeAvailableSlots()));
		return;
	}

	if (method === "POST" && sub === "/slots/reserve") {
		json(res, 200, ok({ uid: "fake-reserved-slot" }));
		return;
	}

	if (method === "DELETE" && sub === "/slots/selected-slot") {
		json(res, 200, ok({}));
		return;
	}

	if (method === "GET" && sub === "/atoms/schedules") {
		json(res, 200, ok(scheduleRow));
		return;
	}

	const mSchedPatch = sub.match(/^\/atoms\/schedules\/([^/]+)$/);
	if (method === "PATCH" && mSchedPatch) {
		json(res, 200, ok(scheduleRow));
		return;
	}

	if (method === "GET" && sub === "/calendars/busy-times") {
		json(res, 200, ok({ busyTimes: [] }));
		return;
	}

	if (method === "GET" && sub === "/calendars") {
		json(res, 200, ok({ connectedCalendars: [] }));
		return;
	}

	if (method === "GET" && sub === "/atoms/schedules/all") {
		json(res, 200, ok([scheduleRow]));
		return;
	}

	const mEtSched = sub.match(/^\/atoms\/schedules\/event-type\/([^/]+)$/);
	if (method === "GET" && mEtSched) {
		json(res, 200, ok(scheduleRow));
		return;
	}

	if (method === "POST" && sub === "/atoms/schedules/create") {
		let body;
		try {
			body = await readBody(req);
		} catch {
			json(res, 400, { status: "error", error: { message: "Invalid JSON" } });
			return;
		}
		const name = body?.name ?? "New schedule";
		json(res, 200, ok({ schedule: { id: Date.now(), name } }));
		return;
	}

	if (method === "POST" && sub === "/bookings") {
		json(res, 200, ok({ uid: "fake-booking-uid", id: 1 }));
		return;
	}

	console.warn(`[fake-cal-api] unhandled ${method} ${sub}`);
	json(res, 200, ok({}));
});

server.listen(PORT, () => {
	console.log(`[fake-cal-api] http://127.0.0.1:${PORT}/v2 (CORS *)`);
});
