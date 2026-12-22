// Fictional demonstration records only. Replace with validated API results in Phase 2.
export const customers = [
  {id:'CUS-001',name:'Customer A',mobile:'Demo 001',area:'Main branch',status:'Active'},
  {id:'CUS-002',name:'Customer B',mobile:'Demo 002',area:'Main branch',status:'Active'},
  {id:'CUS-003',name:'Customer C',mobile:'Demo 003',area:'Main branch',status:'Active'},
  {id:'CUS-004',name:'Customer D',mobile:'Demo 004',area:'Main branch',status:'Active'},
  {id:'CUS-005',name:'Customer E',mobile:'Demo 005',area:'Main branch',status:'Active'},
]
export const loans = [
  {id:'LN-001',customerId:'CUS-001',customer:'Customer A',type:'Daily Interest',principal:50000,outstanding:38500,due:0,status:'Active'},
  {id:'LN-002',customerId:'CUS-002',customer:'Customer B',type:'Weekly Interest',principal:80000,outstanding:62000,due:0,status:'Active'},
  {id:'LN-003',customerId:'CUS-003',customer:'Customer C',type:'Monthly Interest',principal:150000,outstanding:120000,due:0,status:'Active'},
  {id:'LN-004',customerId:'CUS-004',customer:'Customer D',type:'Gold Loan',principal:200000,outstanding:180000,due:0,status:'Active'},
  {id:'LN-005',customerId:'CUS-005',customer:'Customer E',type:'Monthly Interest',principal:100000,outstanding:75000,due:0,status:'Active'},
]
export const payments = []
export const products = ['Daily Interest','Weekly Interest','Monthly Interest','Gold Loan','Vehicle Loan','Home Loan','Personal Loan']
export const money = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(value)
export const sum = (rows,key) => rows.reduce((total,row)=>total+row[key],0)
