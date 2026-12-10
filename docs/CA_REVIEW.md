# Items for the chartered accountant to confirm

KARVEX computes GST and profit as described below. Please confirm each rule is acceptable or say what
should change. Each item says how the software behaves today. Nothing here has been reviewed by a CA yet.

## A. Tax invoice contents and numbering

1. **Invoice number format:** prefix (default `INV-`, set per business) + running number, at most
   16 characters, letters/digits/`-`/`/` only. The sequence restarts each financial year (1 April, IST),
   is never reused (cancelled invoices keep their number), and padding is 4 digits up to 9999, then
   unpadded (`INV-10000`). The same number is allowed again in a new financial year. Is this unique
   enough, or should the year be part of the number (e.g. `INV/25-26/0001`)?
2. **Purchase bills** keep the supplier's own number; it must be unique per supplier per financial year.
3. **Fields printed** on the invoice: seller name, address, GSTIN; buyer name, address, GSTIN if
   entered; invoice number and date; place of supply; per line: description, HSN, quantity, unit,
   rate, discount, taxable value, GST rate; CGST/SGST or IGST totals; round-off; grand total.
   *Not printed today:* "Reverse charge: Yes/No", amount in words, authorised signatory line,
   "Original for recipient / Duplicate for transporter" copies. Which of these are required under Rule 46 for this business?
4. **HSN digits:** the app accepts up to 10 characters and does not validate against turnover-based
   minimums (4/6 digits). Should it enforce a minimum?
5. **B2C invoices above ₹50,000 inter-state** (and other cases needing the buyer's address/state):
   the app does not require buyer details for any amount. Should it?

## B. Tax calculation

6. **Place of supply** decides intra- vs inter-state: if it differs from the business's state, the bill is
   inter-state (IGST); otherwise CGST + SGST. Place of supply is chosen by the user on each bill
   (default: the business's own state, or the party's state once a known party is picked). There is
   no special handling for exports, SEZ, or services.
7. **Rounding, per line:** line amount = qty × rate rounded to paise; discount rounded to paise;
   tax = taxable × rate rounded to paise. **CGST = half the line tax rounded to paise, SGST = the
   remainder** (so CGST and SGST can differ by 1 paisa). Bill total = sum of line taxable + tax,
   **rounded to the nearest rupee**, with the difference shown as round-off.
   Is per-line rounding acceptable, rather than rounding tax once per rate on the invoice total?
8. **Discount** is a percentage per line, applied before tax (reduces taxable value). There is no
   invoice-level discount and no post-supply discount handling.
9. **Not supported:** composition scheme, reverse charge, cess, TCS/TDS, exempt vs nil-rated vs
   non-GST distinction (a 0% line is just 0%), multiple GSTINs per business.

## C. Corrections

10. **Editing a saved invoice is allowed** (the invoice number and sale/purchase type cannot change; the party
    can change only if no payments are recorded against it). Each change is recorded
    in the audit log with before/after values and the user. Is editing an issued invoice acceptable,
    or must corrections after issue be made only through credit/debit notes (sec. 34)? Once a credit
    note exists against an invoice, the invoice can no longer be edited or cancelled.
11. **Cancelling** an invoice requires a reason. A cancelled invoice keeps its number, is excluded from
    all totals and GST reports, and returns its stock. Is cancellation acceptable for invoices from an
    earlier month or an already-filed return period, or should those be blocked?
11a. **Credit notes (sales only)** are issued against one original sales invoice, which is kept unchanged.
    Please confirm each rule:
    - Own series `CN-0001` per financial year, never reused; a reason is required; date between the
      invoice date and today. No time limit is applied (sec. 34 limits the period in which the tax can be
      reduced; the app does not enforce it).
    - Each line refers to an invoice line: quantity and rate may be lower, never higher, and the total
      credited taxable value of a line cannot exceed the invoiced taxable value. The invoice's discount,
      GST rate, place of supply (CGST+SGST or IGST) and party are reused; rounding follows the invoice rules.
    - *Goods returned* adds the quantity back to stock and reduces cost of goods sold at the line's original
      cost. Without it (price correction) stock and COGS are unchanged.
    - Revenue, output GST and sales totals are reduced **in the period of the credit note date**, not the
      invoice date. The GST summary shows sales net of credit notes; it does not list them separately as
      GSTR-1 needs.
    - The invoice's balance becomes total − credited − paid. If the invoice was already paid, the excess
      stays as a credit on the party's ledger; there is no refund voucher.
    - A fully credited invoice shows status *Paid* (nothing left to collect). Is a different label needed?
    - A credit note can be cancelled (with a reason): it keeps its number and its effects are reversed.
    - **Not built:** debit notes, purchase returns, credit notes not linked to an invoice, refunds.
    - The printed credit note shows the title CREDIT NOTE, its number and date, the original invoice
      number and date, and the reason. Does it meet Rule 53 (CGST Rules) as is?

## D. Reports

12. **GST summary** groups taxable value and CGST/SGST/IGST by rate for sales (output) and purchases
    (input), for any date range, by **invoice date**. It is not a GSTR-1/GSTR-3B file: no B2B/B2C
    split, no HSN-wise summary, no document summary. Is the summary useful as is, and which return
    formats are needed first?
13. **Input tax** is the GST on purchase bills. **Expenses** are recorded as a single gross amount with no
    GST split, so GST paid on expenses is not counted as input credit.

## E. Profit and loss

14. **Revenue** = taxable value of active sales (excluding GST), by invoice date.
15. **Cost of goods sold** = quantity sold × the item's **purchase price at the time the sale was first
    saved** (kept on the invoice line, unchanged if the item's price changes later). This is neither
    FIFO nor weighted average, and purchase bills do not update the item's cost automatically.
    Is this acceptable for the owner's management view? It is not meant for statutory accounts.
16. **Expenses** reduce net profit in full in the month they are dated. No depreciation, accruals,
    or prepayments.
17. **Opening stock** is recorded as a quantity; inventory value anywhere in the app is stock × the item's
    current purchase price. Opening party balances are one number per
    party (positive = they owe us / we owe them, by party type).

## F. Other

17a. **KARVEX's own subscription payments** are kept in KARVEX's admin tables, never in any customer's
    books. Whether KARVEX's own invoices to customers need GST (and from what turnover) is a question
    for KARVEX's own accountant; no tax is added to plan prices in the app.

18. **Financial year and dates** use Indian Standard Time.
19. **Retention:** records (including cancelled ones and the audit log) are never deleted by the app.
    Confirm that keeping them for the statutory period (generally 72 months from the annual return due
    date) is all that is needed, and whether customers will expect exports for their own records.
