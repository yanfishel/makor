#!/usr/bin/env python3
"""Draw synthetic financial service licences: the printed layout with invented values.

Usage (from engine/):  python scripts/license_forms.py ../samples/license-forms [--font /path/to/a/Hebrew.ttf]

Two real licences were available when the type was added, so everything they do not show —
no end date, several activities — is drawn here, beside the photo conditions a framed page
meets: a rotation, grey, 100 dpi, a frame, a reflection. The output folder belongs in the
git-ignored samples/. Every number is one of history_scan.SYNTHETIC or obviously made up.
"""

import argparse
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

A4 = (1240, 1754)  # 150 dpi
PERSON = {
    "date": "03/02/2025", "ref": "2025-0001", "number": "10001", "holder": "ישראל ישראלי", "id": "123456782",
    "expiry": "31/12/2027", "activities": ["החלפה של נכס פיננסי בנכס פיננסי אחר", ""],
}
COMPANY = {**PERSON, "ref": "2025-10002", "number": "10002", "holder": 'דוגמה שירותי מטבע בע"מ', "id": "510000003"}
LONG = {**PERSON, "activities": [f"{verb} של נכס פיננסי" for verb in
                                 ("החלפה", "פדיון", "פריטה", "המרה", "מכירה", "העברה", "ניהול", "שמירה")]}


def _visual(text: str) -> str:
    """Hebrew in drawing order: PIL without raqm draws left to right. Digit runs keep theirs."""
    return re.sub(r"\d[\d/.\-]*\d|\d", lambda m: m.group(0)[::-1], text[::-1])


def draw(values: dict, font_path: str) -> Image.Image:
    page = Image.new("RGB", A4, "white")
    pen = ImageDraw.Draw(page)

    def text(x: int, y: int, line: str, size: int = 26, anchor: str = "ra", bold: int = 0) -> None:
        pen.text((x, y), _visual(line), fill="black", font=ImageFont.truetype(font_path, size), anchor=anchor,
                 stroke_width=bold, stroke_fill="black")

    text(620, 90, "מדינת ישראל", 36, "ma", 1)
    text(620, 140, "רשות שוק ההון, ביטוח וחיסכון", 30, "ma")
    text(400, 190, 'ה\' שבט תשפ"ה')
    text(400, 235, values["date"])
    text(400, 280, f"רש. {values['ref']}")
    text(620, 350, "רישיון למתן שירות בנכס פיננסי - בסיסי", 38, "ma", 1)
    pen.rectangle((490, 420, 750, 520), outline="black", width=2)
    text(620, 430, "מס' הרישיון:", anchor="ma")
    text(620, 475, values["number"], anchor="ma")
    text(1100, 550, "בתוקף סמכותי לפי סעיף 15 לחוק הפיקוח על שירותים פיננסיים, ניתן רישיון עבור:")
    pen.rectangle((130, 610, 1110, 780), outline="black", width=5)
    text(860, 630, f"שם בעל הרישיון: {values['holder']}")
    text(860, 680, f"מספר מזהה של בעל הרישיון: {values['id']}")
    if values["expiry"]:
        text(860, 730, f"תוקף הרישיון עד ליום {values['expiry']}", bold=1)
    bottom = 890 + 46 * max(3, len(values["activities"]))
    pen.rectangle((130, 820, 1110, bottom), outline="black", width=5)
    text(1090, 835, "עיסוקים מורשים:", bold=1)
    for i, activity in enumerate(values["activities"]):
        pen.ellipse((1062, 895 + 46 * i, 1070, 903 + 46 * i), fill="black")
        text(1030, 882 + 46 * i, activity)
    pen.rectangle((130, bottom + 30, 1110, bottom + 130), outline="black", width=5)
    text(1080, bottom + 55, "הרישיון ניתן בכפוף לתנאים המפורטים בנספחים א' ו-ב'.")
    text(330, bottom + 200, "פלוני אלמוני", anchor="ma")
    text(330, bottom + 260, "המפקח על נותני שירותים פיננסיים", anchor="ma")
    pen.line((200, 1660, 1040, 1660), fill="black", width=2)
    text(620, 1680, "רח' הדוגמה 1, ירושלים", 22, "ma")
    return page


def _framed(page: Image.Image) -> Image.Image:
    out = Image.new("RGB", (page.width + 80, page.height + 80), (60, 45, 35))
    out.paste(page, (40, 40))
    return out


def _reflection(page: Image.Image) -> Image.Image:
    glare = Image.new("L", page.size, 0)
    ImageDraw.Draw(glare).polygon([(860, 380), (1240, 360), (1240, 720), (1050, 730)], fill=190)
    grey = Image.blend(page, Image.new("RGB", page.size, (150, 150, 155)), 0.35)
    return Image.composite(Image.new("RGB", page.size, "white"), grey, glare)


def variants(font_path: str) -> dict[str, Image.Image]:
    person = draw(PERSON, font_path)
    return {
        "person": person,
        "company": draw(COMPANY, font_path),
        "no-end-date": draw({**PERSON, "expiry": None}, font_path),
        "long-list": draw(LONG, font_path),
        "rotated": person.rotate(3, expand=True, fillcolor=(120, 120, 120)),
        "grey": person.convert("L"),
        "100dpi": person.resize((A4[0] * 2 // 3, A4[1] * 2 // 3)),
        "framed": _framed(person),
        "reflection": _reflection(person),
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out", type=Path)
    ap.add_argument("--font", default="/System/Library/Fonts/Supplemental/Arial.ttf")
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    for name, image in variants(args.font).items():
        image.save(args.out / f"{name}.jpg", quality=92)


if __name__ == "__main__":
    main()
