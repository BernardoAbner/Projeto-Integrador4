from app.anonymize import Anonymizer


def test_identifiers_are_request_local_and_round_trip():
    original = {"device": "SW-ES-01", "ip": "192.168.1.2", "mac": "AA:BB:CC:DD:EE:FF",
                "peer": "2001:db8::1", "fqdn": "core.example.test",
                "description": "SW-ES-01 em 192.168.1.2"}
    privacy = Anonymizer()
    anonymous = privacy.anonymize(original)
    assert anonymous["device"] == "HOST_1"
    assert anonymous["mac"] == "MAC_1"
    assert anonymous["ip"].startswith("IP_")
    assert anonymous["peer"].startswith("IP_")
    assert "SW-ES-01" not in str(anonymous)
    assert {key: privacy.restore(value) for key, value in anonymous.items()} == original
    assert Anonymizer().mapping == {}


def test_repeated_values_cisco_mac_and_ip_host_field():
    privacy = Anonymizer()
    data = privacy.anonymize({"host": "10.0.0.1", "mac": "aabb.ccdd.eeff", "items": ["10.0.0.1"]})
    assert data["host"] == "IP_1"
    assert data["items"] == ["IP_1"]
    assert data["mac"] == "MAC_1"


def test_aliases_cover_ipv6_scopes_macs_and_known_device_without_leaking():
    original = {"device": "SW-FILIAL-01", "if_alias": (
        "uplink SW-FILIAL-01 :: 2001:db8::99 fe80::1%eth0 "
        "192.0.2.50 00-11-22-33-44-55 aabb.ccdd.eeff core.example.test"
    )}
    privacy = Anonymizer()
    result = privacy.anonymize(original)
    alias = result["if_alias"]
    for private in ("SW-FILIAL-01", "::", "2001:db8::99", "fe80::1%eth0",
                    "192.0.2.50", "00-11-22-33-44-55", "aabb.ccdd.eeff", "core.example.test"):
        assert private not in alias
    assert privacy.restore(alias) == original["if_alias"]
