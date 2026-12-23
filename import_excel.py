"""Read-only import: Sheet1 only. No workbook writes or guessed date mappings."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET
import zipfile

SOURCE = Path(r"C:\Users\Legion\Desktop\MY DOCS\NOV 2026.xlsx")
OUTPUT = Path(__file__).parent / "public" / "data.json"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def date_value(value):
    try:
        number = float(value)
        if 20000 < number < 80000:
            return (dt.datetime(1899, 12, 30) + dt.timedelta(days=number)).date().isoformat()
    except (ValueError, TypeError):
        pass
    return None


def main():
    before = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
    records = []
    with zipfile.ZipFile(SOURCE, "r") as book:
        strings = ["".join(e.itertext()) for e in ET.fromstring(book.read("xl/sharedStrings.xml")).findall("m:si", NS)]
        # Deliberately do not load Sheet2.
        for row in ET.fromstring(book.read("xl/worksheets/sheet1.xml")).findall("m:sheetData/m:row", NS):
            if int(row.get("r")) < 3:
                continue
            cells = {}
            for cell in row.findall("m:c", NS):
                v = cell.find("m:v", NS)
                value = v.text if v is not None else ""
                if cell.get("t") == "s":
                    value = strings[int(value)] if value else ""
                elif cell.get("t") == "inlineStr":
                    value = "".join(cell.find("m:is", NS).itertext())
                cells["".join(c for c in cell.get("r") if c.isalpha())] = value
            if not cells.get("B"):
                continue
            records.append({
                "id": f"sheet1-{row.get('r')}", "serial": cells.get("A", ""),
                "name": cells.get("B", ""), "oldBox": cells.get("C", ""),
                "box": cells.get("D", ""), "address": cells.get("E", ""),
                "mobile": cells.get("F", ""), "format": cells.get("G", ""),
                "originalH": cells.get("H", ""), "originalI": cells.get("I", ""),
                "originalJ": cells.get("J", ""),
                "recordedH": date_value(cells.get("H")), "recordedI": date_value(cells.get("I")),
                "payment": "Not set", "status": "Not set",
                "start": "", "end": "", "history": [], "sourceRow": int(row.get("r"))
            })
    after = hashlib.sha256(SOURCE.read_bytes()).hexdigest()
    if before != after:
        raise RuntimeError("Source file changed during import")
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_text(json.dumps({
        "source": SOURCE.name, "sheet": "Sheet1", "sha256": before,
        "importedAt": dt.datetime.now().isoformat(), "records": records
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Imported {len(records)} Sheet1 records. SHA256 unchanged: {before}")


if __name__ == "__main__":
    main()
