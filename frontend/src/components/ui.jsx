import {cloneElement,useId} from 'react'
export function PageHeading({eyebrow='Workspace',title,description,action}) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}
export function Button({children,variant='primary',className='',...props}) {
  return <button type="button" className={'button '+variant+' '+className} {...props}>{children}</button>
}
export function Badge({children}) {
  const tone = ['Overdue','INACTIVE','Inactive','In-active','Closed','Rejected','REJECTED'].includes(children)?'red':['Due today','Pending','PENDING','Review required'].includes(children)?'amber':'green'
  const label=children==='INACTIVE'?'IN-ACTIVE':children
  return <span className={'badge '+tone}>{label}</span>
}
export function Panel({title,subtitle,action,children}) {
  return <section className="panel"><div className="panel-heading"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{action}</div>{children}</section>
}
export function DataTable({columns,rows,empty='No matching records.'}) {
  return <div className="table-scroll"><table><thead><tr>{columns.map(col=><th scope="col" key={col.key}>{col.label}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.id}>{columns.map(col=><td key={col.key}>{col.render?col.render(row):row[col.key]}</td>)}</tr>)}</tbody></table>{!rows.length&&<div className="empty">{empty}</div>}</div>
}
export function Field({label,children}) {
  const id=useId()
  return <div className="field"><label htmlFor={id}>{label}</label>{cloneElement(children,{id})}</div>
}
