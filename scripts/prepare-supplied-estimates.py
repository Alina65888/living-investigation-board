"""Turn the two approved user forms into repeatable templates, retaining their layout.
Usage: python prepare-supplied-estimates.py subsidy-source.docx grant-source.docx
"""
from pathlib import Path
from zipfile import ZipFile, ZIP_STORED
from copy import deepcopy
from lxml import etree as E
import sys
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
N={'w':W}
q=lambda n:'{'+W+'}'+n
OUT=Path(__file__).resolve().parents[1]/'docs/templates'
def text(el,value):
    p=el if el.tag==q('p') else el.find('w:p',N)
    if p is None:p=E.SubElement(el,q('p'))
    rp=p.find('w:r/w:rPr',N);rp=deepcopy(rp) if rp is not None else None
    for child in list(p):
        if child.tag!=q('pPr'):p.remove(child)
    if el.tag!=q('p'):
        for extra in el.findall('w:p',N)[1:]:el.remove(extra)
    r=E.SubElement(p,q('r'))
    if rp is not None:r.append(rp)
    t=E.SubElement(r,q('t'));t.set('{http://www.w3.org/XML/1998/namespace}space','preserve');t.text=value

def row_values(row,values):
    cells=row.findall('w:tc',N)
    assert len(cells)==len(values),(len(cells),values)
    for c,value in zip(cells,values):text(c,value)
    for height in row.findall('w:trPr/w:trHeight',N):height.getparent().remove(height)
    return row

def marked(el,name):
    return [E.Comment(name+':start'),el,E.Comment(name+':end')]

def load(path):
    with ZipFile(path) as z:return {n:z.read(n) for n in z.namelist()}

def save(files,root,name):
    # No real people or editing history from the supplied forms travels into generated documents.
    files['word/document.xml']=E.tostring(root,xml_declaration=True,encoding='UTF-8',standalone=True)
    if 'docProps/core.xml' in files:
        core=E.fromstring(files['docProps/core.xml'])
        for el in core:
            if E.QName(el).localname in ('creator','lastModifiedBy','title','subject','description'):el.text=''
        files['docProps/core.xml']=E.tostring(core,xml_declaration=True,encoding='UTF-8',standalone=True)
    with ZipFile(OUT/name,'w',compression=ZIP_STORED) as z:
        for n,b in files.items():z.writestr(n,b)

def prepare(subsidy,grant):
    files=load(subsidy);root=E.fromstring(files['word/document.xml']);body=root.find('w:body',N)
    tables=body.findall('w:tbl',N);table=tables[0];rows=table.findall('w:tr',N)
    section=row_values(deepcopy(rows[1]),['{{sectionNumber}}.','{{sectionName}}'])
    item=row_values(deepcopy(rows[2]),['{{itemNumber}}','{{itemText}}','{{itemUnit}}','{{itemQuantity}}','{{itemPrice}}','{{itemTotal}}'])
    subtotal=row_values(deepcopy(rows[3]),['','ИТОГО:','{{subtotal}}'])
    total=row_values(deepcopy(rows[22]),['Общий ИТОГ:','{{total}}'])
    for r in rows[1:]:table.remove(r)
    for el in [E.Comment('body:start'),*marked(section,'section'),*marked(item,'item'),*marked(subtotal,'subtotal'),E.Comment('body:end'),total]:table.append(el)
    header=rows[0].find('w:trPr',N)
    if header is None:header=E.SubElement(rows[0],q('trPr'))
    E.SubElement(header,q('tblHeader'))
    heading=body.find('w:p',N);text(heading,'{{heading}}')
    metadata=deepcopy(heading);text(metadata,'{{officialName}}');heading.addnext(metadata)
    customer=deepcopy(heading);text(customer,'{{externalCustomer}}');metadata.addnext(customer)
    signature=deepcopy(tables[1]);row_values(signature.find('w:tr',N),['{{signerPosition}}','{{signerName}}'])
    sig=tables[1];body.replace(sig,deepcopy(signature));sig=body.findall('w:tbl',N)[1];sig.addprevious(E.Comment('signature:start'));sig.addnext(E.Comment('signature:end'))
    save(files,root,'estimate-competition.docx')

    files=load(grant);root=E.fromstring(files['word/document.xml']);body=root.find('w:body',N)
    table=body.find('w:tbl',N);rows=table.findall('w:tr',N);sect=body.find('w:sectPr',N)
    heading=next(p for p in body.findall('w:p',N) if 'Бюджет' in ''.join(p.xpath('.//w:t/text()',namespaces=N)))
    text(heading,'{{heading}}');heading=deepcopy(heading)
    pr=heading.find('w:pPr',N)
    if pr is None:pr=E.SubElement(heading,q('pPr'))
    for old in pr.findall('w:numPr',N):pr.remove(old)
    num=E.SubElement(pr,q('numPr'));E.SubElement(num,q('numId')).set(q('val'),'0')
    meta=deepcopy(heading);text(meta,'{{officialName}}');cust=deepcopy(heading);text(cust,'{{externalCustomer}}')
    section=row_values(deepcopy(rows[4]),['{{sectionNumber}}.','{{sectionName}}','{{sectionTotal}}','{{sectionCofinancing}}','{{sectionRequested}}'])
    item=row_values(deepcopy(rows[5]),['{{itemNumber}}','{{itemText}}','{{itemTotal}}','{{itemCofinancing}}','{{itemRequested}}'])
    for italic in item.findall('.//w:i',N)+item.findall('.//w:iCs',N):italic.getparent().remove(italic)
    total=row_values(deepcopy(rows[38]),['','ИТОГО','{{total}}','{{cofinancing}}','{{requested}}'])
    for r in rows[3:]:table.remove(r)
    for r in rows[:3]:
        pr=r.find('w:trPr',N)
        if pr is None:pr=E.SubElement(r,q('trPr'))
        E.SubElement(pr,q('tblHeader'))
    for el in [E.Comment('body:start'),*marked(section,'section'),*marked(item,'item'),E.Comment('body:end'),total]:table.append(el)
    # Allow long descriptions to wrap and all number cells to align on the right.
    for row in table.findall('w:tr',N):
        for height in row.findall('w:trPr/w:trHeight',N):height.getparent().remove(height)
        for c in row.findall('w:tc',N)[2:]:
            for p in c.findall('w:p',N):
                pr=p.find('w:pPr',N)
                if pr is None:pr=E.SubElement(p,q('pPr'))
                jc=pr.find('w:jc',N)
                if jc is None:jc=E.SubElement(pr,q('jc'))
                jc.set(q('val'),'right')
    for el in list(body):body.remove(el)
    for el in [heading,meta,cust,table,E.Element(q('p')),*marked(signature,'signature'),sect]:body.append(el)
    save(files,root,'estimate-grant.docx')
if __name__=='__main__':prepare(*sys.argv[1:])
