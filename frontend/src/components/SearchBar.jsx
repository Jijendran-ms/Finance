import { Search, X } from 'lucide-react'
export default function SearchBar({value,onChange,placeholder='Search customer, loan number or mobile number...'}) {
  return <div className="search-wrapper"><Search size={18}/><input aria-label={placeholder} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/>{value&&<button className="icon-button" aria-label="Clear search" onClick={()=>onChange('')}><X size={16}/></button>}</div>
}
