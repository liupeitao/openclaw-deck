import { ZipWriter, TextReader, Uint8ArrayWriter } from '@zip.js/zip.js'
import { testPdf } from './fixture.mjs'
import { execFileSync } from 'node:child_process'
async function office(parts) {
  const w = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false })
  for (const [name, text] of Object.entries(parts)) await w.add(name, new TextReader(text))
  return Buffer.from(await w.close())
}
export async function samples() {
  const pdf = testPdf()
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const docx = await office({
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    'word/document.xml':
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>星港观测报告</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>今日风向</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>',
  })
  const xlsx = await office({
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
    'xl/workbook.xml':
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="潮汐" r:id="r1"/><sheet name="气象" r:id="r2"/></sheets></workbook>',
    'xl/sharedStrings.xml': '<sst><si><t>海拔高度</t></si></sst>',
    'xl/worksheets/sheet1.xml':
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>1024</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml':
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>北风</t></is></c></row></sheetData></worksheet>',
  })
  const result = { '地图.png': png, '月报.pdf': pdf, '说明.docx': docx, '数据.xlsx': xlsx }
  if (process.env.FFMPEG)
    result['片段.mp4'] = execFileSync(process.env.FFMPEG, [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=160x96:d=1',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      '-',
    ])
  return result
}
