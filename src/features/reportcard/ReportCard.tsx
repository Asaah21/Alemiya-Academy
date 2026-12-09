import { preschoolBlanks } from '../../lib/curriculum'
import type { CardData } from '../../lib/report-card'
import { formatDate } from '../../lib/terms'
import './report-card.css'

const fmt = (v: number | null) => (v === null ? '' : String(v))

function Field({ label, value, grow = 1 }: { label: string; value?: string | number | null; grow?: number }) {
  return (
    <div className="rc-field" style={{ flexGrow: grow }}>
      <b>{label}</b>
      <span>{value ?? ''}</span>
    </div>
  )
}

// One report card = one A4 page (rules C1, C2). It follows the school's paper cards: one layout for pre-school
// (Nursery and KG) and one for primary.
export default function ReportCard({ card }: { card: CardData }) {
  const s = card.school
  const pre = card.section === 'preschool'
  const blanks = preschoolBlanks(card.className)
  const date = (d: string | null) => (d ? formatDate(d) : '')
  const bands = [...card.scale].sort((a, b) => b.min_score - a.min_score)
  return (
    <section className={`rc-page ${pre ? 'rc-pre' : 'rc-pri'}`} data-report-card={card.studentId}>
      <header className="rc-head">
        {s.logoUrl ? <img className="rc-logo" src={s.logoUrl} alt="" crossOrigin="anonymous" /> : <div className="rc-logo" aria-hidden />}
        <div className="rc-school">
          <h1>{s.name || 'School name'}</h1>
          {s.location && <h2>{s.location}</h2>}
          <h3>Pupil terminal report card for {pre ? 'pre-school' : 'primary'}</h3>
        </div>
        <div className="rc-logo" aria-hidden />
      </header>

      <div className="rc-fields">
        {pre ? (
          <>
            <div className="rc-row"><Field label="Name of pupil" value={card.studentName} grow={3} /><Field label="Academic year" value={card.yearName} /></div>
            <div className="rc-row">
              <Field label="Term" value={card.termName.replace(/^Term\s*/i, '')} />
              <Field label="KG" value={blanks.kg || (blanks.other && !blanks.nursery ? blanks.other : '')} />
              <Field label="Nursery" value={blanks.nursery} />
              <Field label="Vacation date" value={date(card.vacationDate)} grow={2} />
            </div>
            <div className="rc-row">
              <Field label="Reopening date" value={date(card.reopeningDate)} grow={2} />
              <Field label="Number in class" value={card.classSize} />
              <Field label="Position in class" value={card.position ?? ''} />
            </div>
            <div className="rc-row"><Field label="Circuit" value={s.circuit} /></div>
            <div className="rc-row"><Field label="District" value={s.district} grow={2} /><Field label="Region" value={s.region} /></div>
          </>
        ) : (
          <>
            <div className="rc-row"><Field label="Name of pupil" value={card.studentName} grow={3} /><Field label="Basic" value={card.className.replace(/^Basic\s*/i, '')} /><Field label="Academic year" value={card.yearName} grow={2} /></div>
            <div className="rc-row"><Field label="Term" value={card.termName.replace(/^Term\s*/i, '')} /><Field label="Vacation date" value={date(card.vacationDate)} grow={2} /><Field label="Reopening date" value={date(card.reopeningDate)} grow={2} /></div>
            <div className="rc-row"><Field label="Circuit" value={s.circuit} grow={2} /><Field label="Number in class" value={card.classSize} /><Field label="Position in class" value={card.position ?? ''} /></div>
            <div className="rc-row"><Field label="District" value={s.district} grow={2} /><Field label="Region" value={s.region} /></div>
          </>
        )}
      </div>

      <table className="rc-table">
        <colgroup>
          <col className="c-subject" /><col /><col /><col /><col /><col /><col /><col /><col className="c-remarks" /><col className="c-initials" />
        </colgroup>
        <thead>
          <tr>
            <th>Subject</th>
            <th>Class mark</th>
            <th>30% of class mark</th>
            <th>Exam mark</th>
            <th>70% of exam mark</th>
            <th>Total score</th>
            <th>Position in class</th>
            <th>Grade</th>
            <th>Remarks</th>
            <th>Initials</th>
          </tr>
        </thead>
        <tbody>
          {card.subjects.map((sub) => (
            <tr key={sub.name}>
              <td className="rc-subject">{sub.name}</td>
              {sub.absent ? <td colSpan={4} className="rc-absent">Absent</td> : (
                <>
                  <td>{fmt(sub.classMark)}</td>
                  <td>{fmt(sub.classPart)}</td>
                  <td>{fmt(sub.examMark)}</td>
                  <td>{fmt(sub.examPart)}</td>
                </>
              )}
              <td><strong>{fmt(sub.total)}</strong></td>
              <td>{fmt(sub.position)}</td>
              <td><strong>{card.showGrades ? sub.grade : ''}</strong></td>
              <td className="rc-remark">{card.showGrades ? sub.remark : ''}</td>
              <td />
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="rc-subject">Overall total</td>
            <td colSpan={4} />
            <td>{fmt(card.overall)}</td>
            <td colSpan={4} />
          </tr>
        </tfoot>
      </table>

      <div className="rc-fields rc-after">
        <div className="rc-row">
          <Field label="Attendance" value={card.attendance?.present ?? ''} />
          <Field label="out of" value={card.attendance?.schoolDays ?? ''} />
        </div>
        <div className="rc-row"><Field label="Conduct" value={card.conduct} /></div>
        <div className="rc-row"><Field label="Interest" value={card.interest} /></div>
        <div className="rc-row"><Field label="Attitude" value={card.attitude} /></div>
        {pre && <div className="rc-row"><Field label="Areas that need strengthening" value={card.areasToStrengthen} /></div>}
        <div className="rc-row rc-tall"><Field label="Class teacher's remarks" value={card.teacherRemark} /></div>
        {pre ? (
          <div className="rc-row">
            <Field label="Headteacher's name" value={s.headteacherName} grow={3} />
            <Field label="Signature" value="" grow={2} />
            <Field label="Date" value="" />
          </div>
        ) : (
          <div className="rc-row"><Field label="Headteacher's signature" value="" grow={3} /><Field label="Date" value="" /></div>
        )}
      </div>

      {bands.length > 0 && (
        <div className="rc-grading">
          <p>WASSCE grading system</p>
          <table>
            <tbody>
              <tr><th>Mark</th>{bands.map((b) => <td key={b.min_score}>{b.min_score}-{b.max_score}</td>)}</tr>
              <tr><th>Grade</th>{bands.map((b) => <td key={b.min_score}>{b.grade}</td>)}</tr>
              <tr><th>Interpretation</th>{bands.map((b) => <td key={b.min_score}>{b.remark.toUpperCase()}</td>)}</tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
