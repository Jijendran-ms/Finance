import {test} from 'node:test'
import assert from 'node:assert/strict'
import {customers,loans,payments,products,money,sum} from '../src/data/demo.js'

test('demo records have unique identifiers and valid relationships',()=>{
  for(const rows of [customers,loans,payments]) assert.equal(new Set(rows.map(row=>row.id)).size,rows.length)
  for(const loan of loans){
    assert.ok(customers.some(c=>c.id===loan.customerId&&c.name===loan.customer))
    assert.ok(products.includes(loan.type))
    assert.ok(loan.principal>=loan.outstanding&&loan.outstanding>=loan.due&&loan.due>=0)
  }
  for(const payment of payments) assert.ok(loans.some(l=>l.id===payment.loan&&l.customer===payment.customer))
})
test('dashboard totals reconcile with fictional source rows',()=>{
  assert.equal(sum(loans,'outstanding'),475500)
  assert.equal(sum(payments,'amount'),4500)
  assert.equal(sum(loans.filter(l=>l.status==='Due today'),'due'),3000)
  assert.equal(sum(loans.filter(l=>l.status==='Overdue'),'due'),3000)
  assert.equal(products.reduce((total,p)=>total+sum(loans.filter(l=>l.type===p),'outstanding'),0),sum(loans,'outstanding'))
  assert.equal(money(475500),'₹4,75,500')
})
