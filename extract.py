"""Extract Q&A from the docx into questions.json."""
import json
import re
from docx import Document

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
SRC = "2026_Вопросы_и_Ответы_к_зачету_по_ОВП.docx"
QUESTION_NUM_IDS = {"45", "47"}


def para_meta(p):
    pPr = p._p.find(f"{W}pPr")
    ilvl = num_id = None
    if pPr is not None:
        numPr = pPr.find(f"{W}numPr")
        if numPr is not None:
            il = numPr.find(f"{W}ilvl")
            ni = numPr.find(f"{W}numId")
            if il is not None:
                ilvl = il.get(f"{W}val")
            if ni is not None:
                num_id = ni.get(f"{W}val")
    runs = [r for r in p.runs if r.text.strip()]
    bold = bool(runs) and all(r.bold for r in runs)
    style = p.style.name if p.style else "Normal"
    return num_id, ilvl, bold, style


def is_question(num_id, ilvl):
    return num_id in QUESTION_NUM_IDS and ilvl == "0"


SECTION_RE = re.compile(r"(?i)^(теоретические|практические)\s+вопросы\.?$")


def main():
    doc = Document(SRC)
    items = []
    section = "theoretical"
    current = None
    for p in doc.paragraphs:
        text = p.text.strip()
        if not text:
            if current is not None:
                # blank acts as a separator inside answer; ignore
                pass
            continue
        num_id, ilvl, bold, style = para_meta(p)

        m = SECTION_RE.match(text)
        if m:
            section = "theoretical" if "теор" in m.group(1).lower() else "practical"
            continue

        if is_question(num_id, ilvl):
            if current is not None:
                items.append(current)
            current = {
                "id": len(items) + 1,
                "section": section,
                "question": text,
                "blocks": [],
            }
            continue

        if current is None:
            # skip header lines before first question
            continue

        block_type = "p"
        level = 0
        if num_id is not None and num_id not in QUESTION_NUM_IDS:
            block_type = "li"
            try:
                level = int(ilvl) if ilvl is not None else 0
            except ValueError:
                level = 0
        elif bold and style == "Normal":
            block_type = "h"
        elif bold:
            block_type = "h"

        current["blocks"].append({"type": block_type, "level": level, "text": text})

    if current is not None:
        items.append(current)

    # classify: list-type if >=4 li blocks and bullet count >= paragraph count
    for q in items:
        li = sum(1 for b in q["blocks"] if b["type"] == "li")
        pp = sum(1 for b in q["blocks"] if b["type"] == "p")
        q["isList"] = li >= 4 and li >= pp
        q["bulletCount"] = li

    with open("questions.json", "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
    with open("questions.js", "w", encoding="utf-8") as f:
        f.write("window.QUESTIONS_DATA = ")
        json.dump(items, f, ensure_ascii=False)
        f.write(";\n")

    print(f"Wrote {len(items)} questions")
    print(f"  theoretical: {sum(1 for q in items if q['section']=='theoretical')}")
    print(f"  practical:   {sum(1 for q in items if q['section']=='practical')}")
    print(f"  list-type:   {sum(1 for q in items if q['isList'])}")


if __name__ == "__main__":
    main()
