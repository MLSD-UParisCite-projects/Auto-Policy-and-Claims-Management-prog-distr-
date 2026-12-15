from tests.test_policies import NEW_POLICY


def test_stats_on_seed_data(client):
    r = client.get("/policies/stats")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 2
    assert body["countByStatus"] == {"ACTIVE": 2, "SUSPENDED": 0, "EXPIRED": 0}
    assert body["premiumsTotal"] == 970.0
    assert body["avgBonusMalus"] in (0.92, 0.93)
    assert body["byCoverage"] == {
        "TOUS_RISQUES": {"count": 1, "premiumsTotal": 550.0},
        "UNSPECIFIED": {"count": 1, "premiumsTotal": 420.0},
    }


def test_stats_only_count_premiums_of_active_policies(client):
    client.post("/policies", json=NEW_POLICY)
    client.patch("/policies/POL-2026-001/status?status=SUSPENDED", headers={"If-Match": '"1"'})
    body = client.get("/policies/stats").json()
    assert body["total"] == 3
    assert body["countByStatus"]["SUSPENDED"] == 1
    assert set(body["byCoverage"]) == {"TIERS", "UNSPECIFIED"}
    assert body["premiumsTotal"] == round(420.0 + NEW_POLICY["premiumAmount"], 2)


def test_stats_on_empty_portfolio(client):
    for policy_id in ("POL-2026-001", "POL-2026-002"):
        client.delete(f"/policies/{policy_id}")
    body = client.get("/policies/stats").json()
    assert body == {
        "total": 0,
        "countByStatus": {"ACTIVE": 0, "SUSPENDED": 0, "EXPIRED": 0},
        "premiumsTotal": 0.0,
        "avgBonusMalus": 0.0,
        "byCoverage": {},
    }
