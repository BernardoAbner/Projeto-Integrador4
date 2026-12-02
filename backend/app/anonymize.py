"""Request-local pseudonyms. Never retain a mapping beyond the diagnosis call."""

import ipaddress
import re

MAC = re.compile(r"(?i)(?<![\w])(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}(?![\w])|(?<![\w])(?:[0-9a-f]{4}\.){2}[0-9a-f]{4}(?![\w])")
IP = re.compile(r"(?<![\w])(?:[0-9a-fA-F]*:){2,}[0-9a-fA-F:.]*(?:%[\w-]+)?|(?<![\w])(?:\d{1,3}\.){3}\d{1,3}(?![\w])")
FQDN = re.compile(r"(?i)\b(?:[a-z0-9][a-z0-9-]*\.)+[a-z][a-z0-9-]*\b")
HOST_KEYS = {"hostname", "host", "device", "device_name", "switch_name", "computer_name"}


class Anonymizer:
    def __init__(self):
        self.mapping: dict[str, str] = {}
        self.counters: dict[str, int] = {}

    def marker(self, value: str, kind: str) -> str:
        if value not in self.mapping:
            self.counters[kind] = self.counters.get(kind, 0) + 1
            self.mapping[value] = f"{kind}_{self.counters[kind]}"
        return self.mapping[value]

    def text(self, value: str) -> str:
        value = MAC.sub(lambda m: self.marker(m[0], "MAC"), value)
        def ip(match):
            try:
                ipaddress.ip_address(match[0])
                return self.marker(match[0], "IP")
            except ValueError:
                return match[0]
        value = IP.sub(ip, value)
        value = FQDN.sub(lambda m: self.marker(m[0], "HOST"), value)
        # Known single-label names are discovered from structured context keys.
        for original, marker in sorted(self.mapping.items(), key=lambda pair: -len(pair[0])):
            value = re.sub(r"(?<![\w-])" + re.escape(original) + r"(?![\w-])", lambda _: marker, value)
        return value

    def anonymize(self, value):
        if isinstance(value, dict):
            for key, item in value.items():
                if key.lower() in HOST_KEYS and isinstance(item, str) and item:
                    # Detect address-valued host keys before treating them as names.
                    if self.text(item) == item:
                        self.marker(item, "HOST")
            return {key: self.anonymize(item) for key, item in value.items()}
        if isinstance(value, list):
            return [self.anonymize(item) for item in value]
        return self.text(value) if isinstance(value, str) else value

    def restore(self, text: str) -> str:
        reverse = {marker: original for original, marker in self.mapping.items()}
        return re.sub(r"\b(?:IP|MAC|HOST)_\d+\b", lambda m: reverse.get(m[0], m[0]), text)

    def counts(self) -> dict[str, int]:
        """Retorna apenas a contagem por tipo de marcador anonimizado (sem expor valores)."""
        return {
            "IP": self.counters.get("IP", 0),
            "MAC": self.counters.get("MAC", 0),
            "HOST": self.counters.get("HOST", 0),
        }
