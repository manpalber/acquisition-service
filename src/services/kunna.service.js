async function fetchKunnaRecords(start, end) {
    const response = await fetch(process.env.KUNNA_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-token-open-api": process.env.TOKEN
        },
        body: JSON.stringify({
            time_range: { start, end },
            aggregation: {
                operations: "sum",
                interval_minutes: 1440,
                group_by: "device_id"
            },
            filters: [
                { field: "device_id", values: [process.env.KUNNA_ALIAS] },
                { field: "magnitude", values: ["electricityfacility"] }
            ],
            export_format: "json"
        })
    });

    if (!response.ok) {
        throw new Error(`Kunna respondió con HTTP ${response.status}`);
    }

    const body = await response.json();
    const records = body.data?.records;

    if (!Array.isArray(records)) {
        throw new Error(`Respuesta de Kunna sin mediciones: ${body.code ?? "sin código"}`);
    }

    return records;
}

function processKunnaRecords(records) {
    return records
        .map(({ timestamp, value }) => ({
            date: new Date(timestamp),
            consumption: value
        }))
        .filter(({ date, consumption }) =>
            Number.isFinite(date.getTime()) && Number.isFinite(consumption)
        )
        .sort((a, b) => b.date.getTime() - a.date.getTime());
}
function getTimeRange(now = new Date()) {
    const predictionDate = new Date(now);
    predictionDate.setHours(0, 0, 0, 0);

    if (now.getHours() >= 23) {
        predictionDate.setDate(predictionDate.getDate() + 1);
    }

    const start = new Date(predictionDate);
    start.setDate(start.getDate() - 3);

    return {
        start: start.toISOString(),
        end: predictionDate.toISOString(),
        predictionDate
    };
}

function buildFeatures(measurements, predictionDate) {
    if (measurements.length < 3) {
        throw new Error("Kunna no devolvió tres mediciones válidas");
    }

    const [latest, previous, oldest] = measurements;

    return [
        latest.consumption,
        previous.consumption,
        oldest.consumption,
        predictionDate.getHours(),
        (predictionDate.getDay() + 6) % 7,
        predictionDate.getMonth() + 1,
        predictionDate.getDate()
    ];
}

async function acquireSample(now = new Date()) {
    const { start, end, predictionDate } = getTimeRange(now);
    const records = await fetchKunnaRecords(start, end);
    const measurements = processKunnaRecords(records).slice(0, 3);
    const features = buildFeatures(measurements, predictionDate);

    return {
        source: "KUNNA",
        deviceId: process.env.KUNNA_ALIAS,
        magnitude: "electricityfacility",
        metric: "kWh",
        timeStart: new Date(start),
        timeEnd: new Date(end),
        predictionDate,
        measurements: measurements.map(({ date, consumption }) => ({
            timestamp: date,
            consumption
        })),
        features,
        featureCount: features.length
    };
}

module.exports = {
    acquireSample,
    fetchKunnaRecords
};