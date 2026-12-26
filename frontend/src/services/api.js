import axios from 'axios'

// Phase 2: introduce authenticated endpoints; never put secrets in VITE_* variables.
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 10000,
})
export async function checkHealth(signal) {
  const {data} = await api.get('/health',{signal})
  return data
}
export async function checkDatabase(signal) {
  const {data} = await api.get('/db-health',{signal})
  return data
}
export async function getDashboard(signal){
  const {data}=await api.get('/dashboard',{signal})
  return data
}

export async function signIn(username,password){
  const {data}=await api.post('/auth/login',{username,password})
  return data
}
export async function currentUser(signal){
  const {data}=await api.get('/auth/me',{signal})
  return data
}
export async function getCustomers(signal){
  const {data}=await api.get('/customers',{signal})
  return data
}
export async function getCustomer(id,signal){
  const {data}=await api.get(`/customers/${id}`,{signal})
  return data
}
export async function createCustomer(customer){
  const {data}=await api.post('/customers',customer)
  return data
}
export async function editCustomer(id,customer){
  const {data}=await api.put(`/customers/${id}`,customer)
  return data
}
export async function deleteCustomer(id){
  const {data}=await api.delete(`/customers/${id}`)
  return data
}
export async function getTrash(signal){
  const {data}=await api.get('/trash',{signal})
  return data
}
export async function restoreTrashItem(id){
  const {data}=await api.post(`/trash/${id}/restore`)
  return data
}
export async function permanentlyDeleteTrashItem(id){
  const {data}=await api.delete(`/trash/${id}`)
  return data
}
export async function emptyTrash(){
  const {data}=await api.delete('/trash/empty/all')
  return data
}
export async function createLoan(loan){
  const {data}=await api.post('/loans',loan)
  return data
}
export async function createGoldLoan(loan){
  const {data}=await api.post('/loans/gold',loan)
  return data
}
export async function getLoanTermCompletionOptions(id){
  const {data}=await api.get('/loan-approvals/'+encodeURIComponent(id)+'/completion-options')
  return data
}
export async function completeLoanTerms(id,body){
  const {data}=await api.post('/loan-approvals/'+encodeURIComponent(id)+'/complete-terms',body)
  return data
}
export async function getLoanDisbursements(signal){
  const {data}=await api.get('/loan-disbursements',{signal})
  return data
}
export async function recordLoanDisbursement(id,body){
  const {data}=await api.post('/loan-disbursements/'+encodeURIComponent(id)+'/disburse',body)
  return data
}

export async function getLoanRepaymentSchedules(limit=50,offset=0,signal){
  const {data}=await api.get('/loan-repayment-schedules',{params:{limit,offset},signal})
  return data
}
export async function previewLoanRepaymentSchedule(id,policy,signal){
  const {data}=await api.get('/loan-repayment-schedules/'+encodeURIComponent(id)+'/preview',{params:policy?{reducing_policy:policy}:undefined,signal})
  return data
}
export async function getSavedLoanRepaymentSchedule(id,signal){
  const {data}=await api.get('/loan-repayment-schedules/'+encodeURIComponent(id),{signal})
  return data
}
export async function generateLoanRepaymentSchedule(id,scheduleHash){
  const {data}=await api.post('/loan-repayment-schedules/'+encodeURIComponent(id)+'/generate',{schedule_hash:scheduleHash,confirmed_schedule:true})
  return data
}
export async function getLoanCollections(limit=25,offset=0,signal){
  const {data}=await api.get('/loan-collections',{params:{limit,offset},signal})
  return data
}
export async function getLoanCollectionDetail(id,signal){
  const {data}=await api.get('/loan-collections/'+encodeURIComponent(id),{signal})
  return data
}
export async function getLoanCollectionReceipts(id,limit=25,offset=0,signal){
  const {data}=await api.get('/loan-collections/'+encodeURIComponent(id)+'/receipts',{params:{limit,offset},signal})
  return data
}
export async function recordLoanCollection(id,payload){
  const {data}=await api.post('/loan-collections/'+encodeURIComponent(id)+'/record',payload)
  return data
}



export async function getLoanApprovals(signal){
  const {data}=await api.get('/loan-approvals',{signal})
  return data
}
export async function decideLoanApproval(id,decision){
  const {data}=await api.post('/loan-approvals/'+encodeURIComponent(id)+'/decision',decision)
  return data
}
export async function getLoans(signal,gold=false){
  const {data}=await api.get(gold?'/loans/gold':'/loans',{signal})
  return data
}
export async function getAvailableLoanProducts(signal,gold=false){
  const {data}=await api.get(gold?'/loans/gold/available-products':'/loans/available-products',{signal})
  return data
}
export async function getCustomersForLoans(signal){
  const {data}=await api.get('/customers/active-for-loans',{signal})
  return data
}
export async function deleteLoan(id,gold=false){
  const {data}=await api.delete(gold?`/loans/gold/${id}`:`/loans/${id}`)
  return data
}
export async function editLoan(id,loan){
  const {data}=await api.put(`/loans/${id}`,loan)
  return data
}
export async function signOut(){
  await api.post('/auth/logout',{})
}
export async function getUsers(signal){
  const {data}=await api.get('/users',{signal})
  return data
}
export async function createUser(user){
  const {data}=await api.post('/users',user)
  return data
}
export async function editUser(id,user){
  const {data}=await api.put(`/users/${id}`,user)
  return data
}
export async function deleteUser(id){
  const {data}=await api.delete(`/users/${id}`)
  return data
}

export async function getLoanProducts(signal){
  const {data}=await api.get('/loan-products',{signal});
  return data;
}

export async function createLoanProduct(product){
  const {data}=await api.post('/loan-products',product);
  return data;
}

export async function updateLoanProduct(id,product){
  const {data}=await api.put(`/loan-products/${id}`,product);
  return data;
}


// Phase 8: Due Payments & Overdue Tracking
export async function getDuePayments(params = {}, signal) {
    const { data } = await api.get('/due-payments', {
        params,
        signal
    });
    return data;
}

// Phase 9 - Transactions

export async function getTransactions(
  filters = {},
  signal
) {
  const { data } = await api.get('/transactions', {
    params: filters,
    signal
  })

  return data
}

export async function getExpenses(filters = {}, signal) {
  const { data } = await api.get('/expenses', {
    params: filters,
    signal
  })
  return data
}


export async function getExpenseCategories(signal) {
  const { data } = await api.get('/expenses/categories', {
    signal
  })
  return data
}


export async function createExpense(payload) {
  const { data } = await api.post('/expenses', payload)
  return data
}


export async function cancelExpense(id, reason) {
  const payload = typeof reason === 'string'
    ? { reason }
    : reason

  const { data } = await api.post(
    '/expenses/' + encodeURIComponent(id) + '/cancel',
    payload
  )
  return data
}

// Phase 11 - Reports & Financial Analytics
export async function getReports(filters = {}, signal) {
  const { data } = await api.get('/reports', {
    params: filters,
    signal
  })
  return data
}

// Loan Portfolio Analytics
export async function getPortfolioAnalytics(signal, params = {}) {
  const { data } = await api.get('/reports/portfolio', {
    params,
    signal
  })

  return data
}
