/**
 * فایل اکسل دفتر، به شکل «صورت نگله‌بندی» خودِ بازرگان و به زبانی که «ورود از اکسل» سامانه می‌فهمد
 * (HeaderDictionary، RowClassifier، BaleResolver و Reconciler در Application/Features/Import).
 *
 * چرا بی کتابخانه: یک برگهٔ ساده لازم است و فایل باید در برنامهٔ آفلاین، همزمان و هر بار بایت‌به‌بایت یکسان ساخته شود؛
 * سامانه فایل تکراری را از همین یکسانی می‌شناسد (SHA-256). پس هیچ زمان و شناسه‌ای در فایل نیست.
 *
 * ستون دلار عمداً نیست: دفتر چنین چیزی نمی‌پرسد و سامانه نرخ را از جدول نرخ خودش برمی‌دارد؛ ستون خالی یا صفر آن را
 * خراب می‌کرد.
 */
import { toPersianDigits } from '@/lib/format'
import { faJalali, jalaliDotted } from '@/lib/jalali'
import { metersText, parseSerial, pieceArea, totalsOf, type BaleDoc, type BaleEntry, type RugRow } from './model'
import { zip } from './zip'

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const SHEET_NAME = 'عدل‌بندی'

/** ستون‌ها به ترتیب برگه؛ نام‌ها همان‌هایی‌اند که `HeaderDictionary` می‌شناسد. */
const COLUMNS = [
  { title: 'عدل', width: 7 },
  { title: 'شماره', width: 15 },
  { title: 'رنگ متن', width: 11 },
  { title: 'رنگ حاشیه', width: 11 },
  { title: 'نقشه', width: 13 },
  { title: 'محل بافت', width: 15 },
  { title: 'جنس', width: 13 },
  { title: 'تعداد', width: 8 },
  { title: 'طول', width: 9 },
  { title: 'عرض', width: 9 },
  { title: 'مساحت', width: 10 },
] as const
const LAST = 'K'
/**
 * «شمارهٔ قبلی» فقط وقتی کسی زده باشد، و همیشه آخرِ آخر: سطر جمع، خلاصه و فرمول‌ها ستون ثابت دارند و هیچ‌کدام جابه‌جا
 * نمی‌شوند. دفتری که ندارد همان فایل همیشگی را می‌دهد.
 */
const PREV_NO = { title: 'شماره قبلی', width: 14, col: COLUMNS.length + 1, letter: 'L' } as const
const HEADER_ROW = 2

/** شمارهٔ سبک‌ها در `cellXfs` پایین. */
const S = { title: 1, header: 2, text: 3, serial: 4, int: 5, size: 6, footText: 7, footInt: 8, footSize: 9 } as const

export function buildWorkbook(doc: BaleDoc): Uint8Array {
  const bales = doc.bales.filter((b) => b.rows.length > 0).sort((a, b) => a.number - b.number)
  const prevNo = bales.some((b) => b.rows.some((r) => r.prevNo))
  const sheet = new Sheet(prevNo)

  const name = doc.title.trim()
  sheet.text(1, 1, `صورت عدل‌بندی و اظهار فرش صادراتی تاریخ ${jalaliDotted(doc.date)}${name ? ` - ${name}` : ''}`, S.title)
  sheet.merge(`A1:${prevNo ? PREV_NO.letter : LAST}1`)
  COLUMNS.forEach((c, i) => sheet.text(HEADER_ROW, i + 1, c.title, S.header))
  if (prevNo) sheet.text(HEADER_ROW, PREV_NO.col, PREV_NO.title, S.header)

  let row = HEADER_ROW + 1
  for (const bale of bales) row = writeBale(sheet, bale, row)
  writeSummary(sheet, bales, row + 1)

  const encoder = new TextEncoder()
  return zip([
    ['[Content_Types].xml', CONTENT_TYPES],
    ['_rels/.rels', ROOT_RELS],
    ['xl/workbook.xml', WORKBOOK],
    ['xl/_rels/workbook.xml.rels', WORKBOOK_RELS],
    ['xl/styles.xml', STYLES],
    ['xl/sharedStrings.xml', sheet.stringsXml()],
    ['xl/worksheets/sheet1.xml', sheet.xml()],
  ].map(([path, xml]) => [path, encoder.encode(xml)] as const))
}

/** «عدل‌بندی ۱۴۰۵-۰۶-۱۵.xlsx»؛ نام دفتر اگر باشد پشتش می‌آید، بی نویسه‌هایی که ویندوز نمی‌پذیرد. */
export function exportFileName(doc: BaleDoc): string {
  const name = toPersianDigits(doc.title)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .replace(/[. ]+$/, '')
  return `عدل‌بندی ${faJalali(doc.date, '-')}${name ? ` ${name}` : ''}.xlsx`
}

// ── برگه ─────────────────────────────────────────────────────────────────

/** ردیف‌های یک عدل و سطر جمعش؛ شمارهٔ ردیف آزاد بعدی را برمی‌گرداند. */
function writeBale(sheet: Sheet, bale: BaleEntry, first: number): number {
  const last = first + bale.rows.length - 1
  bale.rows.forEach((r, i) => writeRug(sheet, r, first + i))
  sheet.number(first, 1, String(bale.number), S.int)
  // شماره مثل برگهٔ بازرگان یک بار و روی همهٔ ردیف‌های عدل؛ BaleResolver آن را از خانهٔ ادغام‌شده می‌خواند
  if (last > first) {
    for (let r = first + 1; r <= last; r++) sheet.blank(r, 1, S.int)
    sheet.merge(`A${first}:A${last}`)
  }

  // سطر جمع: Reconciler تعداد را از ستون «نقشه» و متراژ را از ستون «عرض» می‌خواند
  const foot = last + 1
  const total = totalsOf(bale.rows)
  for (let c = 1; c <= COLUMNS.length; c++) sheet.blank(foot, c, S.footText)
  sheet.text(foot, 1, 'عدل شماره', S.footText)
  sheet.merge(`A${foot}:B${foot}`)
  sheet.number(foot, 3, String(bale.number), S.footInt)
  sheet.text(foot, 4, 'شامل', S.footText)
  sheet.number(foot, 5, String(total.pieces), S.footInt, `SUM(H${first}:H${last})`)
  sheet.text(foot, 6, 'تخته', S.footText)
  sheet.text(foot, 9, 'جمع متر', S.footText)
  sheet.number(foot, 10, metersText(total.area), S.footSize, `SUM(K${first}:K${last})`)
  sheet.merge(`J${foot}:${LAST}${foot}`)
  if (sheet.prevNo) sheet.blank(foot, PREV_NO.col, S.footText)
  return foot + 1
}

function writeRug(sheet: Sheet, rug: RugRow, row: number) {
  const serial = parseSerial(rug.serial)
  // شمارهٔ عددی عدد می‌نشیند تا اکسل مثلث سبز نزند؛ «0123» و بازه و «A-12» متن‌اند وگرنه صفر یا خودشان عوض می‌شد
  if (serial.ok && serial.value.from !== null && String(serial.value.from) === rug.serial) sheet.number(row, 2, rug.serial, S.serial)
  else sheet.text(row, 2, rug.serial, S.serial)
  const { bgColor, borderColor, pattern, origin, material } = rug.spec
  ;[bgColor, borderColor, pattern, origin, material].forEach((value, i) => sheet.text(row, 3 + i, specText(value), S.text))
  sheet.number(row, 8, String(rug.qty), S.int)
  sheet.number(row, 9, metersText(rug.lengthCm), S.size)
  sheet.number(row, 10, metersText(rug.widthCm), S.size)
  sheet.number(row, 11, metersText(pieceArea(rug.lengthCm, rug.widthCm) * rug.qty), S.size, `ROUND(I${row}*J${row},2)*H${row}`)
  // همیشه متن، حتی وقتی همه‌اش رقم است: «0045» در پروندهٔ قدیمی با «45» یکی نیست
  if (sheet.prevNo) sheet.text(row, PREV_NO.col, specText(rug.prevNo ?? ''), S.text)
}

/** ردیفی که «عدل شماره» در آن باشد نزد سامانه سطر جمع است و بی‌صدا جا می‌ماند؛ پس این دو واژه از هم جدا می‌شوند. */
function specText(value: string): string {
  return value.replace(/(عدل|نگله)[\s\u200c]+(?=شماره)/g, '$1، ')
}

/** خلاصهٔ ته برگه؛ جای ستون‌ها (D شماره، E تخته، F متر) را سامانه ثابت می‌خواند. */
function writeSummary(sheet: Sheet, bales: readonly BaleEntry[], first: number) {
  if (bales.length === 0) return
  ;['عدل', 'تعداد فرش', 'متراژ'].forEach((title, i) => sheet.text(first, 4 + i, title, S.header))
  bales.forEach((bale, i) => {
    const total = totalsOf(bale.rows)
    sheet.number(first + 1 + i, 4, String(bale.number), S.int)
    sheet.number(first + 1 + i, 5, String(total.pieces), S.int)
    sheet.number(first + 1 + i, 6, metersText(total.area), S.size)
  })
  const foot = first + bales.length + 1
  const all = totalsOf(bales.flatMap((b) => b.rows))
  sheet.text(foot, 4, 'جمع', S.footText)
  sheet.number(foot, 5, String(all.pieces), S.footInt, `SUM(E${first + 1}:E${foot - 1})`)
  sheet.number(foot, 6, metersText(all.area), S.footSize, `SUM(F${first + 1}:F${foot - 1})`)
}

/** خانه‌ها و متن‌های مشترک یک برگه؛ متن هرگز فرمول نمی‌شود چون همیشه shared string است. */
class Sheet {
  private readonly rows = new Map<number, Map<number, string>>()
  private readonly strings = new Map<string, number>()
  private readonly merges: string[] = []

  constructor(readonly prevNo: boolean) {}

  private put(row: number, col: number, xml: string) {
    let cells = this.rows.get(row)
    if (!cells) this.rows.set(row, (cells = new Map()))
    cells.set(col, xml)
  }

  blank(row: number, col: number, style: number) {
    this.put(row, col, `<c r="${address(row, col)}" s="${style}"/>`)
  }

  text(row: number, col: number, value: string, style: number) {
    if (!value) return this.blank(row, col, style)
    let index = this.strings.get(value)
    if (index === undefined) this.strings.set(value, (index = this.strings.size))
    this.put(row, col, `<c r="${address(row, col)}" s="${style}" t="s"><v>${index}</v></c>`)
  }

  number(row: number, col: number, value: string, style: number, formula?: string) {
    this.put(row, col, `<c r="${address(row, col)}" s="${style}">${formula ? `<f>${formula}</f>` : ''}<v>${value}</v></c>`)
  }

  merge(range: string) {
    this.merges.push(range)
  }

  stringsXml(): string {
    const items = [...this.strings.keys()].map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('')
    return `${XML}<sst xmlns="${MAIN}" uniqueCount="${this.strings.size}">${items}</sst>`
  }

  xml(): string {
    const rows = [...this.rows.entries()].sort((a, b) => a[0] - b[0]).map(([row, cells]) => {
      const height = row === 1 ? 30 : row === HEADER_ROW ? 24 : 20
      const body = [...cells.entries()].sort((a, b) => a[0] - b[0]).map(([, xml]) => xml).join('')
      return `<row r="${row}" ht="${height}" customHeight="1">${body}</row>`
    }).join('')
    const columns = this.prevNo ? [...COLUMNS, PREV_NO] : COLUMNS
    // مثلث سبز «عدد به شکل متن» روی ستونی که عمداً متن است کاربر را به تبدیل به عدد وسوسه می‌کند
    const textNumbers = this.prevNo
      ? `<ignoredErrors><ignoredError sqref="${PREV_NO.letter}${HEADER_ROW + 1}:${PREV_NO.letter}${Math.max(...this.rows.keys())}" numberStoredAsText="1"/></ignoredErrors>`
      : ''
    const cols = columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`).join('')
    // ترتیب عنصرها را خودِ قالب فایل تعیین کرده؛ جابه‌جایی‌شان اکسل را به «تعمیر فایل» می‌اندازد
    return `${XML}<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
      + `<sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="${HEADER_ROW}" topLeftCell="A${HEADER_ROW + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${cols}</cols><sheetData>${rows}</sheetData>`
      + `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      + '<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>'
      + '<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>'
      + '<headerFooter><oddFooter>&amp;Cصفحهٔ &amp;P از &amp;N</oddFooter></headerFooter>' + textNumbers + '</worksheet>'
  }
}

function address(row: number, col: number): string {
  return `${String.fromCharCode(64 + col)}${row}`
}

/** نویسه‌های کنترلی و نیمهٔ جداافتادهٔ ایموجی در XML ممنوع‌اند و کل فایل را ناخوانا می‌کنند. */
function escapeXml(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// ── بخش‌های ثابت فایل ────────────────────────────────────────────────────

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006'
const PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

const CONTENT_TYPES = `${XML}<Types xmlns="${PKG}/content-types">`
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
  + `<Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/>`
  + `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${PART}.worksheet+xml"/>`
  + `<Override PartName="/xl/styles.xml" ContentType="${PART}.styles+xml"/>`
  + `<Override PartName="/xl/sharedStrings.xml" ContentType="${PART}.sharedStrings+xml"/></Types>`

const ROOT_RELS = `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`

/** `Print_Titles`: عنوان و سرستون بالای هر صفحهٔ چاپ تکرار می‌شوند. */
const WORKBOOK = `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews>`
  + `<sheets><sheet name="${SHEET_NAME}" sheetId="1" r:id="rId1"/></sheets>`
  + `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${SHEET_NAME}'!$1:$${HEADER_ROW}</definedName></definedNames></workbook>`

const WORKBOOK_RELS = `${XML}<Relationships xmlns="${PKG}/relationships">`
  + `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>`
  + `<Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/>`
  + `<Relationship Id="rId3" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`

const STYLES = (() => {
  const font = (size: number, bold: boolean) => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><name val="Tahoma"/><family val="2"/></font>`
  const fill = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`
  const side = (name: string) => `<${name} style="thin"><color rgb="FF8C8C8C"/></${name}>`
  // readingOrder: ۲ راست‌به‌چپ برای متن فارسی، ۱ چپ‌به‌راست تا «3911 - 3960» وارونه دیده نشود
  const xf = (numFmt: number, fontId: number, fillId: number, border: number, order: number, shrink = false) =>
    `<xf numFmtId="${numFmt}" fontId="${fontId}" fillId="${fillId}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">`
    + `<alignment horizontal="center" vertical="center"${shrink ? ' shrinkToFit="1"' : ''} readingOrder="${order}"/></xf>`
  const cells = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    xf(0, 2, 0, 0, 2), // title
    xf(0, 1, 2, 1, 2), // header
    xf(0, 0, 0, 1, 2, true), // text
    xf(0, 0, 0, 1, 1), // serial
    xf(1, 0, 0, 1, 1), // int
    xf(2, 0, 0, 1, 1), // size «0.00»
    xf(0, 1, 3, 1, 2), // footText
    xf(1, 1, 3, 1, 1), // footInt
    xf(2, 1, 3, 1, 1), // footSize
  ]
  return `${XML}<styleSheet xmlns="${MAIN}"><fonts count="3">${font(10, false)}${font(10, true)}${font(13, true)}</fonts>`
    + `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('FFE7DCC8')}${fill('FFF3EDE2')}</fills>`
    + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border></borders>`
    + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${cells.length}">${cells.join('')}</cellXfs></styleSheet>`
})()
