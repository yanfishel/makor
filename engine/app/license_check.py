"""Local checks on the financial service licence (no API calls, pure math).

Nothing on the page is printed twice and it carries no machine-readable zone, so there is
no second reading to compare with and `verified` is out of reach: the best verdict is
`partial`, earned by the holder's check digit. Whether the licence is still in force is not
said here — the engine keeps no clock, and the caller has date_of_expiry.
"""

import re

from .mrz_check import ID_DIGITS, israeli_id_checksum_valid
from .schemas import LicenseExtraction, ValidationReport

_ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def dates_reversed(licence: LicenseExtraction) -> bool:
    """The end date is before the issue date. False when either was not read as a full date:
    that check could not run, and nothing here reports it as passed."""
    issued, expires = licence.date_of_issue.value or "", licence.date_of_expiry.value or ""
    return bool(_ISO_DATE.match(issued) and _ISO_DATE.match(expires) and expires < issued)


def validate(licence: LicenseExtraction) -> ValidationReport:
    report = ValidationReport()
    holder_id = licence.id_number.value or ""
    # One check digit serves a person's ת.ז. and a company's ח.פ.; it says something only
    # about all nine digits (israeli_id_checksum_valid would pad a shorter read with zeros).
    if len(holder_id) == ID_DIGITS:
        report.id_number_checksum_valid = israeli_id_checksum_valid(holder_id)
    if report.id_number_checksum_valid is False or dates_reversed(licence):
        report.overall = "mismatch"
    elif report.id_number_checksum_valid:
        report.overall = "partial"
    return report
