from datetime import date

PROBLEM_JSON = "application/problem+json"

REQUEST = {
    "coverageType": "TOUS_RISQUES",
    "vehicleValue": 18000,
    "vehicleYear": date.today().year - 5,
    "driverAge": 34,
    "bonusMalus": 0.85,
}


def test_quote(client):
    r = client.post("/quotes", json=REQUEST)
    assert r.status_code == 200
    body = r.json()
    assert body["currency"] == "EUR"
    assert body["base"] == 720.0
    assert body["premium"] == round(720 * 1.25 * 0.975 * 1.0 * 0.85, 2)
    assert [f["code"] for f in body["breakdown"]] == ["vehicle_value", "vehicle_age", "driver_age", "bonus_malus"]
    assert body["breakdown"][3]["impact"] < 0
    assert round(body["base"] + sum(f["impact"] for f in body["breakdown"]), 2) == body["premium"]


def test_quote_validation(client):
    bad = {**REQUEST, "coverageType": "LUXE", "driverAge": 16, "bonusMalus": 4, "vehicleValue": -1}
    r = client.post("/quotes", json=bad)
    assert r.status_code == 422
    assert r.headers["content-type"] == PROBLEM_JSON
    fields = {e["field"] for e in r.json()["errors"]}
    assert {"coverageType", "driverAge", "bonusMalus", "vehicleValue"} <= fields


def test_quote_rejects_future_vehicle(client):
    r = client.post("/quotes", json={**REQUEST, "vehicleYear": date.today().year + 5})
    assert r.status_code == 422


def test_boolean_is_not_a_vehicle_value(client):
    body = {"coverageType": "TOUS_RISQUES", "vehicleValue": False, "vehicleYear": 2021, "driverAge": 34}
    assert client.post("/quotes", json=body).status_code == 422
