import {
  SMS_ENTRY_NOTE,
  readPastedTexts,
  readSms,
  readSmsAmount,
  readSmsDate,
  smsDraft,
  smsHash,
  splitPastedTexts,
  type SmsReading,
  type SmsTransaction,
} from '@/lib/sms-parse';

const NOW = new Date(2026, 11, 10, 12, 0, 0);

const txn = (text: string): SmsTransaction => {
  const reading = readSms(text, NOW);
  if (reading.kind !== 'transaction')
    throw new Error(`Expected a transaction, got ${reading.kind}: ${text}`);
  return reading;
};

const kindOf = (reading: SmsReading) =>
  reading.kind === 'skipped' ? `skipped:${reading.reason}` : reading.kind;

describe('readSms: debits', () => {
  it('reads an HDFC UPI "Sent" alert', () => {
    const r = txn(
      'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26 Ref 634512345678 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808'
    );
    expect(r).toMatchObject({
      amount: 250,
      direction: 'debit',
      date: '2026-12-10',
      last4: '1234',
      bank: 'HDFC',
      mode: 'UPI',
      merchant: 'Swiggy',
      category: 'Food & Drinks',
    });
  });

  it('reads an HDFC credit card spend and ignores the balance', () => {
    const r = txn(
      'Spent Rs.1,299.00 On HDFC Bank Card 5678 At AMAZON On 2026-12-09:13:45:12 Bal Rs.45,210.50 Not You? Call 18002586161'
    );
    expect(r).toMatchObject({
      amount: 1299,
      direction: 'debit',
      date: '2026-12-09',
      time: '13:45',
      last4: '5678',
      mode: 'Credit Card',
      merchant: 'Amazon',
      category: 'Shopping',
    });
  });

  it('reads an ICICI debit where the payee is "credited"', () => {
    const r = txn(
      'ICICI Bank Acct XX123 debited for Rs 480.00 on 08-Dec-26; ZOMATO LIMITED credited. UPI:634598765432. Call 18002662 for dispute.'
    );
    expect(r).toMatchObject({
      amount: 480,
      direction: 'debit',
      date: '2026-12-08',
      last4: '123',
      bank: 'ICICI',
      mode: 'UPI',
      merchant: 'Zomato',
    });
  });

  it('reads an ICICI credit card spend with an available limit', () => {
    const r = txn(
      'INR 2,150.00 spent using ICICI Bank Card XX9012 on 07-Dec-26 on FLIPKART. Avl Limit: INR 1,12,500.00. If not you, call 1800 2080.'
    );
    expect(r).toMatchObject({
      amount: 2150,
      mode: 'Credit Card',
      last4: '9012',
      merchant: 'Flipkart',
      date: '2026-12-07',
    });
  });

  it('reads an SBI UPI debit with no currency word', () => {
    const r = txn(
      'Dear UPI user A/C X4321 debited by 120.0 on date 09Dec26 trf to RAPIDO Refno 634500011122. If not u? call 1800111109. -SBI'
    );
    expect(r).toMatchObject({
      amount: 120,
      direction: 'debit',
      date: '2026-12-09',
      last4: '4321',
      bank: 'SBI',
      mode: 'UPI',
      merchant: 'Rapido',
      category: 'Transport',
    });
  });

  it('reads an Axis UPI path merchant', () => {
    const r = txn(
      'INR 349.00 debited A/c no. XX7788 10-12-26, 09:12:44 UPI/P2M/634512349876/NETFLIX INDIA Not you? SMS BLOCKUPI Cust ID to 919951860002 Axis Bank'
    );
    expect(r).toMatchObject({
      amount: 349,
      date: '2026-12-10',
      time: '09:12',
      last4: '7788',
      bank: 'Axis',
      merchant: 'Netflix',
      category: 'Entertainment',
    });
  });

  it('reads a Kotak sent-to-VPA alert', () => {
    const r = txn(
      'Sent Rs.60.00 from Kotak Bank AC X5566 to chaiwala.point@okaxis on 10-12-26.UPI Ref 634511112222. Not you, https://kotak.com/KBANKT/Fraud'
    );
    expect(r).toMatchObject({
      amount: 60,
      bank: 'Kotak',
      last4: '5566',
      mode: 'UPI',
      merchant: 'Chaiwala Point',
    });
  });
});

describe('readSms: credits', () => {
  it('reads a salary credit as income', () => {
    const r = txn(
      'Your A/c XX1234 is credited with INR 85,000.00 on 01-12-26 by NEFT from ACME TECHNOLOGIES PVT LTD towards SALARY DEC. Avl Bal INR 1,02,340.00 -HDFC'
    );
    expect(r).toMatchObject({
      amount: 85000,
      direction: 'credit',
      date: '2026-12-01',
      merchant: 'Acme Technologies',
      category: 'Salary',
      refund: false,
    });
  });

  it('reads a UPI receipt from a person', () => {
    const r = txn(
      'Received Rs.500.00 in your HDFC Bank A/C *1234 from VPA rahul.sharma@okicici on 09-12-26 Ref 634500000001'
    );
    expect(r).toMatchObject({
      amount: 500,
      direction: 'credit',
      merchant: 'Rahul Sharma',
      mode: 'UPI',
    });
  });

  it('reads a refund, even when the payment had failed', () => {
    const r = txn(
      'Rs 250.00 reversed to your A/c XX1234 for failed txn at SWIGGY on 10-12-26. -Axis Bank'
    );
    expect(r).toMatchObject({ direction: 'credit', refund: true, category: 'Refund' });
  });
});

describe('readSms: not drafted', () => {
  it.each([
    [
      'otp',
      '123456 is your OTP for txn of Rs 2,000 at AMAZON on HDFC Bank Card 5678. Valid for 5 mins. Do not share.',
    ],
    [
      'failed',
      'Your txn of Rs 450 at UBER on card XX5678 has been declined due to insufficient limit.',
    ],
    [
      'card_due',
      'Your HDFC Bank Credit Card XX5678 statement is generated. Total Amt Due Rs 12,340, Min Amt Due Rs 620, Due Date 28-12-26.',
    ],
    [
      'card_bill',
      'Payment of Rs 12,340.00 received towards your Credit Card XX5678 on 10-12-26. Thank you.',
    ],
    ['atm', 'Rs 2000.00 withdrawn at ATM S1AW1234 from A/c XX1234 on 10-12-26. Avl Bal Rs 50,000.'],
    [
      'promo',
      'Get a pre-approved personal loan of up to Rs 5,00,000 at 10.5%. Apply now: http://example.com',
    ],
    ['not_payment', 'Your Amazon order has shipped and will arrive tomorrow.'],
  ])('%s', (reason, text) => {
    expect(kindOf(readSms(text, NOW))).toBe(`skipped:${reason}`);
  });

  it('keeps a bank-looking text with an amount but no verb as unreadable', () => {
    expect(readSms('HDFC Bank: A/c XX1234 Rs 4,500 NEFT 10-12-26 Ref 1234567', NOW).kind).toBe(
      'unreadable'
    );
  });

  it('does not take an OTP warning in a real spend for an OTP', () => {
    expect(
      readSms('Rs 99 spent on card XX5678 at SPOTIFY. Never share your OTP with anyone.', NOW).kind
    ).toBe('transaction');
  });
});

describe('dates', () => {
  it('reads day-first numeric dates and named months', () => {
    expect(readSmsDate('on 05/11/2026', NOW)).toBe('2026-11-05');
    expect(readSmsDate('on 5-Nov-26', NOW)).toBe('2026-11-05');
    expect(readSmsDate('on 05 Nov 2026', NOW)).toBe('2026-11-05');
  });

  it('puts a yearless late-December date in last year when read in early January', () => {
    expect(readSmsDate('on 28 Dec', new Date(2027, 0, 2))).toBe('2026-12-28');
  });

  it('refuses a date in the future and an impossible one', () => {
    expect(readSmsDate('on 31/12/26', NOW)).toBeNull();
    expect(readSmsDate('on 31/02/26', NOW)).toBeNull();
  });
});

describe('splitting and identity', () => {
  it('splits on blank lines and on lines that are each a whole alert, once each', () => {
    const one = 'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26';
    const two = 'Sent Rs.60.00 From HDFC Bank A/C *1234 To RAPIDO On 10/12/26';
    expect(splitPastedTexts(`${one}\n${two}`)).toEqual([one, two]);
    expect(splitPastedTexts(`${one}\n\n${two}\n\n${one}`)).toEqual([one, two]);
  });

  it('joins a wrapped alert back into one text', () => {
    expect(splitPastedTexts('Sent Rs.250.00 From HDFC Bank\nA/C *1234 To SWIGGY')).toEqual([
      'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY',
    ]);
  });

  it('gives the same id whatever the spacing', () => {
    expect(smsHash('Sent  Rs.250\nTo SWIGGY')).toBe(smsHash('sent rs.250 to swiggy'));
  });

  it('reads a whole paste', () => {
    const readings = readPastedTexts(
      'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26\n\n123456 is your OTP',
      NOW
    );
    expect(readings.map(kindOf)).toEqual(['transaction', 'skipped:otp']);
  });
});

describe('smsDraft', () => {
  it('makes a draft that never carries the text', () => {
    const draft = smsDraft(
      txn('Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26 Ref 634512345678')
    );
    expect(draft).toMatchObject({
      type: 'expense',
      title: 'Swiggy',
      amount: 250,
      mode: 'UPI',
      account_hint: 'HDFC XX1234',
      note: SMS_ENTRY_NOTE,
      source_text: null,
      date: '2026-12-10',
      missing_fields: [],
    });
  });

  it('asks for a date when the text gave none', () => {
    const draft = smsDraft(txn('Rs 99 spent on card XX5678 at SPOTIFY.'));
    expect(draft.missing_fields).toEqual(['date']);
  });
});

describe('review fixes (12 Dec): texts that read as the wrong money', () => {
  it('a biller receiving your payment is money out, not income', () => {
    expect(
      txn(
        'We have received your payment of Rs.799.00 towards Airtel bill for 98XXXXXX12. Thank you.'
      )
    ).toMatchObject({ direction: 'debit', amount: 799, category: 'Bills' });
    expect(
      txn('Payment of Rs 1,200.00 received for your BESCOM electricity bill on 10-12-2026.')
    ).toMatchObject({ direction: 'debit', amount: 1200, date: '2026-12-10' });
  });

  it('a transfer "received by the beneficiary" is your debit', () => {
    expect(
      txn(
        'IMPS of Rs 3,000.00 to Priya received by the beneficiary. Debited from A/c XX1234 on 09-12-26. -Kotak'
      )
    ).toMatchObject({ direction: 'debit', amount: 3000, merchant: 'Priya', last4: '1234' });
  });

  it('a request "received" is not money', () => {
    expect(kindOf(readSms('Your request for Rs 10,000 has been received.', NOW))).toBe(
      'skipped:not_payment'
    );
  });

  it('a real credit still reads as one', () => {
    expect(
      txn('Rs.5,000.00 received in your A/c XX1234 from RAHUL via UPI on 09-12-26. -SBI')
    ).toMatchObject({ direction: 'credit', amount: 5000 });
  });

  it('a notice before an autopay or mandate charge is not drafted', () => {
    for (const text of [
      'Your UPI-Mandate for Rs 199.00 towards NETFLIX will be debited on 15-12-2026. -HDFC Bank',
      'Rs.649 will be debited from your HDFC Bank Card XX1234 towards Spotify as per standing instruction on 14/12/26',
      'Pre-debit alert: Rs 1,499 for Amazon Prime is scheduled on 16-Dec-26 from A/c XX1234.',
    ]) {
      expect(kindOf(readSms(text, NOW))).toBe('skipped:upcoming');
    }
  });

  it('a loan offer that says "credited" is an offer', () => {
    expect(
      kindOf(
        readSms(
          'Rs 5,00,000 can be credited to your account in 10 mins! Pre-approved personal loan. Apply now: bit.ly/x',
          NOW
        )
      )
    ).toBe('skipped:promo');
    expect(
      kindOf(
        readSms('Congrats! Rs.5,000 credited instantly. Get a pre-approved loan. Apply now', NOW)
      )
    ).toBe('skipped:promo');
    // A real credit with an ad tacked on keeps its account number, and stays a credit.
    expect(
      txn(
        'Rs.5,000.00 credited to A/c XX1234 on 09-12-26 by NEFT from ACME PVT LTD. Get a pre-approved loan, apply now'
      )
    ).toMatchObject({ direction: 'credit', amount: 5000 });
  });

  it('reads "Rs:" and "INR:" amounts', () => {
    expect(
      txn('A/c *1234 Debited for Rs:150.00 on 10-12-2026 by UPI ref 634512345679 -Canara Bank')
    ).toMatchObject({ amount: 150, direction: 'debit', bank: 'Canara' });
    expect(txn('INR:2,450.50 spent on card XX9876 at CROMA on 09-12-26')).toMatchObject({
      amount: 2450.5,
    });
  });

  it("takes the person's bank, not the payee's UPI handle", () => {
    expect(
      txn(
        'Rs.500.00 debited from A/c XX1234 on 09-12-26 to VPA swiggy@icici UPI Ref 634512345680. -Federal Bank'
      )
    ).toMatchObject({ bank: 'Federal', merchant: 'Swiggy' });
    expect(
      txn('Rs.500.00 debited from A/c XX1234 on 09-12-26 to VPA swiggy@icici UPI Ref 634512345680')
        .bank
    ).toBeNull();
  });

  it('reads month-first dates and the HDFC "Thank you for using" card alert', () => {
    expect(readSmsDate('Spent at DMART on Dec 10, 2026.', NOW)).toBe('2026-12-10');
    expect(readSmsDate('on December 9 2026', NOW)).toBe('2026-12-09');
    expect(
      txn(
        'Thank you for using HDFC Bank Card XX1234 for Rs. 1500.00 at AMAZON on 2026-12-09:13:45:12'
      )
    ).toMatchObject({ direction: 'debit', amount: 1500, merchant: 'Amazon', date: '2026-12-09' });
  });
});

describe('review fixes (15 Dec): reversals, money from others, lakh amounts', () => {
  // A reversal gives back an earlier spend: money in (a refund), never a second spend.
  it.each([
    [
      'Dear Customer, your Txn of Rs.500.00 at AMAZON on 10-12-26 has been reversed to your a/c XX1234.',
      { amount: 500, merchant: 'Amazon', date: '2026-12-10', last4: '1234' },
    ],
    [
      'Your purchase of Rs 499 at Amazon on HDFC Bank Card xx1234 has been refunded.',
      { amount: 499, merchant: 'Amazon', bank: 'HDFC', last4: '1234' },
    ],
    [
      'Rs.500 debited from a/c XX1234 on 10-12-26 has been reversed. UPI Ref 123456789012',
      { amount: 500, merchant: null, date: '2026-12-10' },
    ],
    [
      'Amount of Rs 500 debited from your a/c XX1234 on 10-Dec-26 has been credited back. -HDFC',
      { amount: 500, merchant: null, bank: 'HDFC' },
    ],
    [
      'Refund of Rs 499 from AMAZON credited to your HDFC Bank Credit Card XX1234 on 09-12-26.',
      { amount: 499, merchant: 'Amazon', mode: 'Credit Card' },
    ],
  ])('reads "%s" as a refund', (text, expected) => {
    const r = txn(text);
    expect(r).toMatchObject({ ...expected, direction: 'credit', refund: true, category: 'Refund' });
    expect(smsDraft(r)).toMatchObject({ type: 'income' });
  });

  it.each([
    [
      'skipped:failed',
      'Your txn of Rs 500 at SWIGGY failed. The amount will be reversed to your a/c XX1234 within 5 days',
    ],
    [
      'skipped:failed',
      'Your UPI txn of Rs 500 to abc@ybl failed. Amount debited will be refunded in 48 hrs.',
    ],
    [
      'skipped:refund_due',
      'Rs.500 debited from A/c XX1234 on 10-12-26 will be reversed within 5 working days. -SBI',
    ],
    [
      'skipped:refund_due',
      'Refund of Rs 499 for your Amazon order will be credited to A/c XX1234 in 5-7 days.',
    ],
  ])('a failed payment or a refund still to come is not drafted (%s)', (expected, text) => {
    expect(kindOf(readSms(text, NOW))).toBe(expected);
  });

  it.each([
    [
      'RAHUL has paid you Rs 500 to your HDFC Bank A/c XX1234 UPI Ref 634512345678',
      { amount: 500, merchant: 'Rahul', bank: 'HDFC', last4: '1234', mode: 'UPI' },
    ],
    [
      'Rs.500 sent to you by RAHUL; credited to a/c XX1234 on 10-12-26',
      { amount: 500, merchant: 'Rahul', last4: '1234', date: '2026-12-10' },
    ],
  ])('money someone paid you is money in: "%s"', (text, expected) => {
    expect(txn(text)).toMatchObject({ ...expected, direction: 'credit', refund: false });
  });

  it.each([
    ['Rs 1.5 lakh credited to your a/c XX1234 on 10-12-26 -SBI', 150000],
    ['Rs 2 lakhs credited to your a/c XX1234 on 10-12-26 -SBI', 200000],
    ['INR 3 lac received in A/c XX1234 from ACME on 10-12-26', 300000],
    ['Rs 5L credited to A/c XX1234 on 10-12-26 by NEFT from ACME', 500000],
    ['Rs 1.2 crore credited to A/c XX1234 on 10-12-26 by RTGS from ACME', 12000000],
    ['Rs.1,00,000.00 credited to A/c XX1234 on 10-12-26', 100000],
  ])('reads "%s" as %d', (text, amount) => {
    expect(txn(text).amount).toBe(amount);
  });

  it('does not take "Cr" (credited) for crore', () => {
    expect(readSmsAmount('INR 500.00 Cr to A/c XX1234 on 10-12-26')).toBe(500);
  });

  it('keeps titles and trailing words out of merchant names', () => {
    expect(
      txn('Rs 2,000.00 debited from A/c XX1234 on 09-12-26 -Transferred to Mr. RAHUL KUMAR')
        .merchant
    ).toBe('Rahul Kumar');
  });

  // Ordinary alerts read exactly as before.
  it.each([
    [
      'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26 Ref 634512345678',
      { direction: 'debit', amount: 250, merchant: 'Swiggy', mode: 'UPI', refund: false },
    ],
    [
      'Spent Rs.1,299.00 On HDFC Bank Card 5678 At AMAZON On 2026-12-09:13:45:12 Bal Rs.45,210.50',
      { direction: 'debit', amount: 1299, merchant: 'Amazon', mode: 'Credit Card', refund: false },
    ],
    [
      'Rs 300 paid to RAJU STORE via UPI from A/c XX1234 on 09-12-26 Ref 634500001234',
      { direction: 'debit', amount: 300, merchant: 'Raju Store', mode: 'UPI' },
    ],
    [
      'Your A/c XX1234 is credited with INR 85,000.00 on 01-12-26 by NEFT from ACME TECHNOLOGIES PVT LTD towards SALARY DEC. -HDFC',
      { direction: 'credit', amount: 85000, category: 'Salary', refund: false },
    ],
    [
      'Received Rs.500.00 in your HDFC Bank A/C *1234 from VPA rahul.sharma@okicici on 09-12-26',
      { direction: 'credit', amount: 500, merchant: 'Rahul Sharma', refund: false },
    ],
  ])('still reads "%s"', (text, expected) => {
    expect(txn(text)).toMatchObject(expected);
  });

  it('still skips an ATM withdrawal', () => {
    expect(
      kindOf(readSms('Rs 2000.00 withdrawn at ATM S1AW1234 from A/c XX1234 on 10-12-26.', NOW))
    ).toBe('skipped:atm');
  });
});
