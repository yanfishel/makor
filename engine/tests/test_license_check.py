"""license_check.py is pure math, postprocess_license pure string work: no model calls."""

import pytest

from app.license_check import validate
from app.postprocess import postprocess_license
from app.schemas import ExtractedField, LicenseExtraction


def licence(document_type="financial_service_license", notes=None, **values) -> LicenseExtraction:
    fields = {name: ExtractedField(value=values.pop(name, None), confidence="high")
              for name, info in LicenseExtraction.model_fields.items() if info.annotation is ExtractedField}
    assert not values, f"unknown fields: {values}"
    return LicenseExtraction(document_type=document_type, notes=notes, **fields)


@pytest.mark.parametrize("values,overall,checksum", [
    ({"id_number": "123456782"}, "partial", True),
    ({"id_number": "510000003"}, "partial", True),  # a company number: the same check digit
    ({"id_number": "123456783"}, "mismatch", False),
    ({"id_number": None}, "unverified", None),
    ({"id_number": "12345678"}, "unverified", None),  # not nine digits: the check did not run
    ({"id_number": "123456782", "date_of_issue": "2025-02-03", "date_of_expiry": "2027-12-31"}, "partial", True),
    ({"id_number": "123456782", "date_of_issue": "2025-02-03", "date_of_expiry": None}, "partial", True),
    ({"id_number": "123456782", "date_of_issue": "2025-02-03", "date_of_expiry": "2024-12-31"}, "mismatch", True),
    ({"id_number": None, "date_of_issue": "2025-02-03", "date_of_expiry": "2024-12-31"}, "mismatch", None),
    ({"id_number": "123456782", "date_of_issue": "2025-02-03", "date_of_expiry": "12.24"}, "partial", True),  # not comparable
])
def test_verdicts(values, overall, checksum):
    report = validate(licence(**values))
    assert (report.overall, report.id_number_checksum_valid) == (overall, checksum)


def test_postprocess_normalises_what_the_page_prints():
    out = postprocess_license(licence(
        date_of_issue="03/02/2025", date_of_expiry=" ", license_number="מס' 10001", id_number="1 2345678 2",
        reference_number=" 2025-0001 ", permitted_activities="• החלפה של נכס פיננסי\n•\n\n- פדיון, פריטה - והמרה\n"))
    assert out.date_of_issue.value == "2025-02-03" and out.date_of_expiry.value is None
    assert out.license_number.value == "10001" and out.id_number.value == "123456782"
    assert out.reference_number.value == "2025-0001"  # the dash is part of the number
    assert out.permitted_activities.value == "החלפה של נכס פיננסי\nפדיון, פריטה - והמרה"


def test_postprocess_restores_a_lost_leading_zero_and_nothing_else():
    assert postprocess_license(licence(id_number="12345674")).id_number.value == "012345674"
    assert postprocess_license(licence(id_number="1234567")).id_number.value == "1234567"
