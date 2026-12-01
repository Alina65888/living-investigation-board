"""Remove layout-only blank paragraphs and paragraph gaps from the shipped DOCX files.
Run after preparing templates; keep fields, repeat markers, page breaks and table cells.
"""
from pathlib import Path
from zipfile import ZipFile, ZIP_STORED
from io import BytesIO
from lxml import etree as E

W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
ns={'w':W}
def tag(name): return '{'+W+'}'+name

def compact(root):
    removed=0
    for p in list(root.iter(tag('p'))):
        visible=''.join(p.xpath('.//w:t/text()',namespaces=ns)).strip()
        structural=p.xpath('.//w:drawing|.//w:pict|.//w:object|.//w:sectPr|.//w:fldChar|.//w:instrText|.//w:bookmarkStart|.//w:commentRangeStart|.//w:sdt|.//w:br[@w:type="page" or @w:type="column"]|.//w:pageBreakBefore[not(@w:val="0" or @w:val="false")]|.//comment()',namespaces=ns)
        if not visible and not structural:
            p.getparent().remove(p);removed+=1
    for tc in root.iter(tag('tc')):
        if not len(tc) or tc[-1].tag!=tag('p'):
            p=E.SubElement(tc,tag('p'));pr=E.SubElement(p,tag('pPr'));rp=E.SubElement(pr,tag('rPr'));E.SubElement(rp,tag('sz')).set(tag('val'),'2')
    for p in root.iter(tag('p')):
        if p.find(tag('pPr')) is None:p.insert(0,E.Element(tag('pPr')))
    for pr in root.iter(tag('pPr')):
        sp=pr.find(tag('spacing'))
        if sp is None:
            sp=E.Element(tag('spacing'));rp=pr.find(tag('rPr'));pr.insert(list(pr).index(rp) if rp is not None else len(pr),sp)
        for k in ['before','after','beforeLines','afterLines','beforeAutospacing','afterAutospacing']:sp.attrib.pop(tag(k),None)
        for k in ['before','after','beforeAutospacing','afterAutospacing']:sp.set(tag(k),'0')
    return removed

for path in sorted((Path(__file__).resolve().parents[1]/'docs/templates').glob('*.docx')):
    with ZipFile(path) as archive:
        entries=archive.infolist();files={i.filename:archive.read(i.filename) for i in entries}
    removed=0
    for name in files:
        if name=='word/styles.xml' or name=='word/document.xml' or (name.startswith(('word/header','word/footer')) and name.endswith('.xml')):
            root=E.fromstring(files[name])
            if path.name.startswith('estimate-') and name=='word/document.xml':
                for p in list(root.iter(tag('p'))):
                    if '{{externalCustomer}}' in ''.join(p.xpath('.//w:t/text()',namespaces=ns)):p.getparent().remove(p)
            removed+=compact(root)
            files[name]=E.tostring(root,encoding='UTF-8',xml_declaration=True,standalone=True)
    out=BytesIO()
    with ZipFile(out,'w',compression=ZIP_STORED) as archive:
        for entry in entries:archive.writestr(entry,files[entry.filename])
    path.write_bytes(out.getvalue());print(path.name, 'removed',removed)
