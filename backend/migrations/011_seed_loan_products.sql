INSERT INTO loan_products (
    product_code,
    product_name,
    category,
    status
)
VALUES
    ('LP001', 'Daily Interest',   'LOAN', 'DRAFT'),
    ('LP002', 'Weekly Interest',  'LOAN', 'DRAFT'),
    ('LP003', 'Monthly Interest', 'LOAN', 'DRAFT'),
    ('LP004', 'Gold Loan',        'GOLD', 'DRAFT'),
    ('LP005', 'Vehicle Loan',     'LOAN', 'DRAFT'),
    ('LP006', 'Home Loan',        'LOAN', 'DRAFT'),
    ('LP007', 'Personal Loan',    'LOAN', 'DRAFT')
ON DUPLICATE KEY UPDATE id = id;
