"""Add fixed source links to the exported Inputs worksheet."""
import json
from pathlib import Path
import sys
import zipfile
from xml.etree import ElementTree as ET

book = Path(sys.argv[1])
p = json.loads(Path("pricing.json").read_text())
with zipfile.ZipFile(book) as source:
    files = {k: source.read(k) for k in source.namelist()}
x = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
rel = "http://schemas.openxmlformats.org/package/2006/relationships"
ET.register_namespace("x", x)
ET.register_namespace("r", r)
path = "xl/worksheets/sheet2.xml"
target = "xl/worksheets/_rels/sheet2.xml.rels"
assert target not in files
sheet = ET.fromstring(files[path])
rels = ET.Element("Relationships", xmlns=rel)
links = ET.Element(f"{{{x}}}hyperlinks")
for ref, key in [("H8", "rental"), ("H19", "source")]:
    ET.SubElement(links, f"{{{x}}}hyperlink", {"ref": ref, f"{{{r}}}id": key})
    ET.SubElement(rels, "Relationship", Id=key, Type=r+"/hyperlink", Target=p[key], TargetMode="External")
sheet.insert(list(sheet).index(sheet.find(f"{{{x}}}pageMargins")), links)
files[path] = ET.tostring(sheet, encoding="utf-8", xml_declaration=True)
files[target] = ET.tostring(rels, encoding="utf-8", xml_declaration=True)
with zipfile.ZipFile(book,"w",zipfile.ZIP_DEFLATED) as dest:
    for name, data in files.items():
        dest.writestr(name, data)
