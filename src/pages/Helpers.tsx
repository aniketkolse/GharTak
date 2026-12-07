import React, { useState } from 'react';
import {
  Heart,
  ShieldCheck,
  Smartphone,
  CreditCard,
  Landmark,
  Wallet,
  CheckCircle2,
  Sparkles,
  X,
  Loader2,
  QrCode,
  Info,
  ArrowLeft,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

type PaymentMethod = 'upi' | 'card' | 'netbanking' | 'wallet';

interface DemoSupporter {
  id: string;
  name: string;
  amount: number;
  methodLabel: string;
  note: string;
  timeLabel: string;
  receiptId: string;
}

const PRESET_AMOUNTS = [100, 500, 1000] as const;

const UPI_APPS = [
  { id: 'gpay', label: 'Google Pay' },
  { id: 'phonepe', label: 'PhonePe' },
  { id: 'paytm', label: 'Paytm UPI' },
  { id: 'bhim', label: 'BHIM' },
] as const;

const BANKS = [
  'State Bank of India',
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'Kotak Mahindra',
  'Bank of Maharashtra',
] as const;

const WALLETS = [
  'Paytm Wallet',
  'Amazon Pay',
  'PhonePe Wallet',
  'MobiKwik',
] as const;

export const Helpers: React.FC = () => {
  const { lang, t, goBack, canGoBack, showToast } = useApp();

  const [selectedPreset, setSelectedPreset] = useState<number | 'custom'>(500);
  const [customAmount, setCustomAmount] = useState('250');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');

  // Demo-only method fields
  const [selectedUpiApp, setSelectedUpiApp] = useState<string>('gpay');
  const [upiId, setUpiId] = useState('pune.rider@okaxis');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [cardHolder, setCardHolder] = useState('');
  const [selectedBank, setSelectedBank] = useState<string>(BANKS[0]);
  const [selectedWallet, setSelectedWallet] = useState<string>(WALLETS[0]);

  const [supporterName, setSupporterName] = useState('');
  const [supporterNote, setSupporterNote] = useState('');
  const [processing, setProcessing] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<DemoSupporter | null>(null);
  const [sessionSupporters, setSessionSupporters] = useState<DemoSupporter[]>([]);

  const numericAmount =
    selectedPreset === 'custom'
      ? Math.max(0, Math.floor(Number(customAmount) || 0))
      : selectedPreset;

  const isAmountValid = numericAmount >= 10 && numericAmount <= 50000;

  const formatCardInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 16);
    return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
  };

  const formatExpiryInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    if (digits.length >= 3) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
    return digits;
  };

  const getTierImpact = (amt: number) => {
    if (lang === 'mr') {
      if (amt >= 1000) return '१ महिन्याचा लाइव्ह मॅप, बस रूटिंग आणि AI सर्व्हर खर्च';
      if (amt >= 500) return 'आठवड्याचा पुणे मेट्रो + PMPML लाइव्ह डेटा सर्व्हर';
      return 'दिवसभराचे लाइव्ह नकाशे आणि Gemini AI मार्गदर्शन';
    }
    if (lang === 'hi') {
      if (amt >= 1000) return '1 महीने का लाइव मैप, बस रूटिंग और AI सर्वर खर्च';
      if (amt >= 500) return 'एक हफ्ते का पुणे मेट्रो + PMPML लाइव डेटा सर्वर';
      return 'दिन भर के लाइव मैप और Gemini AI गाइडेंस';
    }
    if (amt >= 1000) return 'Fuels 1 month of live transit routing, maps & Gemini AI';
    if (amt >= 500) return 'Covers a full week of live Pune Metro & PMPML feeds';
    return 'Keeps GharTak fast, ad-free & live for Pune commuters';
  };

  const handleDemoPay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAmountValid) {
      showToast(
        lang === 'mr'
          ? 'कृपया ₹10 ते ₹50,000 दरम्यान रक्कम टाका'
          : lang === 'hi'
            ? 'कृपया ₹10 से ₹50,000 के बीच राशि दर्ज करें'
            : 'Please enter a demo amount between ₹10 and ₹50,000'
      );
      return;
    }

    setProcessing(true);
    window.setTimeout(() => {
      const methodLabel =
        paymentMethod === 'upi'
          ? `UPI · ${UPI_APPS.find((u) => u.id === selectedUpiApp)?.label || 'UPI'}`
          : paymentMethod === 'card'
            ? `Demo Card · •••• ${cardNumber.replace(/\D/g, '').slice(-4) || '4242'}`
            : paymentMethod === 'netbanking'
              ? `NetBanking · ${selectedBank}`
              : `Wallet · ${selectedWallet}`;

      const receipt: DemoSupporter = {
        id: `demo-${Date.now()}`,
        name:
          supporterName.trim() ||
          (lang === 'mr' ? 'पुणे प्रवासी' : lang === 'hi' ? 'पुणे यात्री' : 'Pune Commuter'),
        amount: numericAmount,
        methodLabel,
        note: supporterNote.trim(),
        timeLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        receiptId: `DEMO-GT-${String(Date.now()).slice(-6)}`,
      };

      setSessionSupporters((prev) => [receipt, ...prev].slice(0, 8));
      setActiveReceipt(receipt);
      setProcessing(false);
    }, 850);
  };

  const methodTabs: Array<{ id: PaymentMethod; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'upi', label: 'UPI', icon: Smartphone },
    { id: 'card', label: lang === 'mr' ? 'कार्ड' : lang === 'hi' ? 'कार्ड' : 'Card', icon: CreditCard },
    {
      id: 'netbanking',
      label: lang === 'mr' ? 'नेटबँकिंग' : lang === 'hi' ? 'नेटबैंकिंग' : 'NetBank',
      icon: Landmark,
    },
    { id: 'wallet', label: lang === 'mr' ? 'वॉलेट' : lang === 'hi' ? 'वॉलेट' : 'Wallets', icon: Wallet },
  ];

  return (
    <div className="h-full min-h-0 gt-page flex flex-col">
      {/* Header */}
      <header className="shrink-0 bg-[var(--white)] border-b border-[var(--line)] px-4 py-3 lg:px-8 lg:py-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {canGoBack && (
            <button
              type="button"
              onClick={() => goBack('/')}
              aria-label={t.backBtnLabel}
              className="gt-icon-btn shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] font-extrabold text-[var(--ink)] leading-tight truncate">
              {lang === 'mr'
                ? 'डेव्हलपर्सना मदत करा'
                : lang === 'hi'
                  ? 'डेवलपर्स को सपोर्ट करें'
                  : 'Support Developers'}
            </h1>
            <p className="text-xs font-semibold text-[var(--muted)] truncate">
              {lang === 'mr'
                ? 'घरतक पुणे कम्युनिटी प्रकल्प · केवळ डेमो पेमेंट'
                : lang === 'hi'
                  ? 'घरतक पुणे कम्युनिटी प्रोजेक्ट · केवल डेमो पेमेंट'
                  : 'Back the builders of GharTak · Demo Checkout'}
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-[var(--yellow-soft)] border border-[var(--yellow)] text-[10px] font-extrabold text-[var(--ink)] uppercase tracking-wider shrink-0">
          DEMO ONLY
        </span>
      </header>

      {/* Scrollable Body */}
      <form
        onSubmit={handleDemoPay}
        className="gt-scroll-body gt-no-scrollbar px-4 py-3.5 flex flex-col gap-3.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-4 lg:px-8 lg:py-6 lg:max-w-[1080px] lg:mx-auto lg:w-full"
      >
        {/* Clear Demo Mode Notice */}
        <div
          role="note"
          className="rounded-[14px] bg-[var(--yellow-soft)] border border-[var(--yellow)] px-3.5 py-2.5 flex items-start gap-2.5 lg:col-span-2"
        >
          <Info className="w-4 h-4 text-[var(--ink)] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-[11px] font-bold text-[var(--ink)] leading-snug m-0">
            {lang === 'mr'
              ? 'डेमो मोड: कोणतेही खरे पैसे कापले जात नाहीत. कृपया खरे कार्ड किंवा बँक तपशील टाकू नका — तुम्ही सर्व पेमेंट पर्याय सुरक्षितपणे तपासू शकता.'
              : lang === 'hi'
                ? 'डेमो मोड: कोई असली पैसा नहीं काटा जाता। कृपया असली कार्ड या बैंक जानकारी न डालें — आप सभी पेमेंट विकल्प सुरक्षित रूप से आज़मा सकते हैं।'
                : 'Demo Mode: No real money is charged and no payment is processed. Please do not enter real financial details — explore the checkout flow freely.'}
          </p>
        </div>

        {/* Hero Story Card with 3 Pune Metro Line Accent Strip */}
        <section className="gt-card bg-[var(--white)] border border-[var(--line)] relative overflow-hidden shrink-0 lg:col-span-2">
          <div
            aria-hidden="true"
            className="grid grid-cols-3 h-1.5 w-full"
          >
            <span className="bg-[var(--violet)]" />
            <span className="bg-[var(--aqua-line)]" />
            <span className="bg-[var(--pink)]" />
          </div>
          <div className="p-4 flex items-start gap-3">
            <div className="w-11 h-11 rounded-[14px] bg-[var(--pink-soft)] border border-[var(--pink)]/20 text-[var(--pink)] flex items-center justify-center shrink-0">
              <Heart className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[16px] font-extrabold text-[var(--ink)] leading-snug">
                {lang === 'mr'
                  ? 'घरतक आवडले का? आमच्या टीमला प्रोत्साहन द्या'
                  : lang === 'hi'
                    ? 'क्या आपको GharTak पसंद आया? हमारी टीम का हौसला बढ़ाएं'
                    : 'Love GharTak? Fuel the Pune transit builders'}
              </h2>
              <p className="text-xs font-medium text-[var(--muted)] mt-1 leading-relaxed">
                {lang === 'mr'
                  ? 'तुमच्या स्वेच्छा मदतीमुळे पुणे मेट्रो ३ लाईन्स, लाइव्ह PMPML बस ट्रॅकिंग आणि मराठी/हिंदी AI नेव्हिगेशन सर्वांसाठी मोफत राहते.'
                  : lang === 'hi'
                    ? 'आपके स्वैच्छिक योगदान से पुणे की तीनों मेट्रो लाइन, लाइव PMPML बस ट्रैकिंग और AI नेविगेशन सभी यात्रियों के लिए मुफ्त रहता है।'
                    : 'Optional contributions help keep all 3 Pune Metro corridors, smooth live PMPML tracking, and trilingual AI navigation ad-free and open.'}
              </p>
            </div>
          </div>
        </section>

        <div className="contents lg:flex lg:flex-col lg:gap-4 lg:min-w-0">
        {/* Step 1: Choose Amount */}
        <section className="gt-card p-4 flex flex-col gap-3 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
              {lang === 'mr'
                ? '१. मदतीची रक्कम निवडा'
                : lang === 'hi'
                  ? '1. सहयोग राशि चुनें'
                  : '1. Choose Support Amount'}
            </span>
            <span className="text-xs font-extrabold text-[var(--pink)] gt-num">
              ₹{numericAmount.toLocaleString('en-IN')}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {PRESET_AMOUNTS.map((amt) => {
              const active = selectedPreset === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setSelectedPreset(amt)}
                  aria-pressed={active}
                  className={`min-h-[48px] rounded-[14px] border text-sm font-extrabold gt-num transition-all ${
                    active
                      ? 'bg-[var(--pink)] text-[var(--white)] border-[var(--pink)] shadow-[var(--shadow-hard-pink)]'
                      : 'bg-[var(--cream)] text-[var(--ink)] border-[var(--line)] hover:border-[var(--pink)]'
                  }`}
                >
                  ₹{amt}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedPreset('custom')}
              aria-pressed={selectedPreset === 'custom'}
              className={`min-h-[48px] rounded-[14px] border text-xs font-extrabold transition-all ${
                selectedPreset === 'custom'
                  ? 'bg-[var(--pink)] text-[var(--white)] border-[var(--pink)] shadow-[var(--shadow-hard-pink)]'
                  : 'bg-[var(--cream)] text-[var(--ink)] border-[var(--line)] hover:border-[var(--pink)]'
              }`}
            >
              {lang === 'mr' ? 'इतर' : lang === 'hi' ? 'अन्य' : 'Custom'}
            </button>
          </div>

          {selectedPreset === 'custom' && (
            <div className="flex items-center gap-2 rounded-[14px] bg-[var(--cream)] border border-[var(--line)] px-3.5 py-2 focus-within:border-[var(--pink)]">
              <span className="text-base font-extrabold text-[var(--ink)]">₹</span>
              <input
                type="number"
                min={10}
                max={50000}
                inputMode="numeric"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                placeholder="250"
                aria-label="Custom support amount in INR"
                className="w-full bg-transparent text-base font-extrabold text-[var(--ink)] outline-none gt-num"
              />
            </div>
          )}

          <div className="rounded-[12px] bg-[var(--pink-soft)]/60 px-3 py-2 flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
            <Sparkles className="w-4 h-4 text-[var(--pink)] shrink-0" aria-hidden="true" />
            <span>{getTierImpact(numericAmount)}</span>
          </div>
        </section>

        {/* Step 2: Payment Method Selector (Demo Only) */}
        <section className="gt-card p-4 flex flex-col gap-3 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
              {lang === 'mr'
                ? '२. पेमेंट पद्धत (डेमो)'
                : lang === 'hi'
                  ? '2. पेमेंट तरीका (डेमो)'
                  : '2. Payment Method (Demo)'}
            </span>
            <span className="text-[10px] font-extrabold text-[var(--green)] inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Sandbox</span>
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="Demo payment methods">
            {methodTabs.map((tab) => {
              const Icon = tab.icon;
              const active = paymentMethod === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPaymentMethod(tab.id)}
                  className={`min-h-[54px] rounded-[12px] border px-1.5 py-2 flex flex-col items-center justify-center gap-1 transition-all ${
                    active
                      ? 'bg-[var(--pink)] text-[var(--white)] border-[var(--pink)] shadow-[var(--shadow-hard-pink)]'
                      : 'bg-[var(--cream)] text-[var(--ink)] border-[var(--line)] hover:border-[var(--pink)]/40'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[10px] font-extrabold leading-none">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* UPI Panel */}
          {paymentMethod === 'upi' && (
            <div className="flex flex-col gap-3 pt-1">
              <div className="grid grid-cols-2 gap-2">
                {UPI_APPS.map((app) => {
                  const active = selectedUpiApp === app.id;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => setSelectedUpiApp(app.id)}
                      className={`min-h-[44px] rounded-[12px] border px-3 text-xs font-extrabold flex items-center justify-between transition-all ${
                        active
                          ? 'bg-[var(--green-soft)] border-[var(--green)] text-[var(--green)]'
                          : 'bg-[var(--white)] border-[var(--line)] text-[var(--ink)]'
                      }`}
                    >
                      <span>{app.label}</span>
                      {active && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-bold text-[var(--muted)]">
                  {lang === 'mr' ? 'डेमो UPI आयडी' : lang === 'hi' ? 'डेमो UPI आईडी' : 'Demo UPI ID'}
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourname@okaxis"
                  className="gt-input text-xs"
                />
              </div>

              {/* Crisp Inline Demo UPI QR */}
              <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] p-3 flex items-center gap-3">
                <div className="w-16 h-16 rounded-[10px] bg-[var(--white)] border border-[var(--line)] p-1.5 flex items-center justify-center text-[var(--ink)] shrink-0">
                  <QrCode className="w-12 h-12" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-[var(--ink)]">
                    {lang === 'mr'
                      ? 'डेमो UPI QR कोड'
                      : lang === 'hi'
                        ? 'डेमो UPI QR कोड'
                        : 'Instant Demo UPI QR'}
                  </div>
                  <div className="text-[11px] font-semibold text-[var(--muted)] mt-0.5">
                    ghartak.dev@demo · ₹{numericAmount.toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] font-bold text-[var(--pink)] mt-0.5">
                    {lang === 'mr'
                      ? 'केवळ सिम्युलेशन — स्कॅन करू नका'
                      : lang === 'hi'
                        ? 'केवल सिमुलेशन — असली पेमेंट नहीं'
                        : 'Simulation visual only · Tap button below'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Card Panel */}
          {paymentMethod === 'card' && (
            <div className="flex flex-col gap-2.5 pt-1">
              <input
                type="text"
                inputMode="numeric"
                value={cardNumber}
                onChange={(e) => setCardNumber(formatCardInput(e.target.value))}
                placeholder="4532 0000 0000 4242 (Demo digits)"
                aria-label="Demo card number"
                className="gt-input text-xs gt-num"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  value={cardExpiry}
                  onChange={(e) => setCardExpiry(formatExpiryInput(e.target.value))}
                  placeholder="MM/YY"
                  aria-label="Demo card expiry"
                  className="gt-input text-xs gt-num"
                />
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={3}
                  value={cardCvv}
                  onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  placeholder="CVV (123)"
                  aria-label="Demo card CVV"
                  className="gt-input text-xs gt-num"
                />
              </div>
              <input
                type="text"
                value={cardHolder}
                onChange={(e) => setCardHolder(e.target.value)}
                placeholder={
                  lang === 'mr'
                    ? 'कार्डधारकाचे नाव (डेमो)'
                    : lang === 'hi'
                      ? 'कार्डधारक का नाम (डेमो)'
                      : 'Name on Card (Demo)'
                }
                className="gt-input text-xs"
              />
            </div>
          )}

          {/* NetBanking Panel */}
          {paymentMethod === 'netbanking' && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              {BANKS.map((bank) => {
                const active = selectedBank === bank;
                return (
                  <button
                    key={bank}
                    type="button"
                    onClick={() => setSelectedBank(bank)}
                    className={`min-h-[44px] rounded-[12px] border px-3 text-left text-xs font-extrabold transition-all ${
                      active
                        ? 'bg-[var(--blue-soft)] border-[var(--blue)] text-[var(--blue)]'
                        : 'bg-[var(--white)] border-[var(--line)] text-[var(--ink)]'
                    }`}
                  >
                    {bank}
                  </button>
                );
              })}
            </div>
          )}

          {/* Wallets Panel */}
          {paymentMethod === 'wallet' && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              {WALLETS.map((w) => {
                const active = selectedWallet === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setSelectedWallet(w)}
                    className={`min-h-[44px] rounded-[12px] border px-3 text-left text-xs font-extrabold transition-all ${
                      active
                        ? 'bg-[var(--pink-soft)] border-[var(--pink)] text-[var(--pink)]'
                        : 'bg-[var(--white)] border-[var(--line)] text-[var(--ink)]'
                    }`}
                  >
                    {w}
                  </button>
                );
              })}
            </div>
          )}
        </section>
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-4 lg:min-w-0">
        {/* Step 3: Optional Supporter Name & Message */}
        <section className="gt-card p-4 flex flex-col gap-2.5 shrink-0">
          <span className="text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
            {lang === 'mr'
              ? '३. तुमचे नाव व संदेश (ऐच्छिक)'
              : lang === 'hi'
                ? '3. आपका नाम व संदेश (वैकल्पिक)'
                : '3. Name & Note (Optional)'}
          </span>
          <input
            type="text"
            value={supporterName}
            onChange={(e) => setSupporterName(e.target.value)}
            placeholder={
              lang === 'mr'
                ? 'तुमचे नाव (उदा. पुणे प्रवासी)'
                : lang === 'hi'
                  ? 'आपका नाम (उदा. पुणे यात्री)'
                  : 'Your name (defaults to Pune Commuter)'
            }
            className="gt-input text-xs"
          />
          <input
            type="text"
            value={supporterNote}
            onChange={(e) => setSupporterNote(e.target.value)}
            placeholder={
              lang === 'mr'
                ? 'टीमसाठी संदेश (उदा. छान काम!)'
                : lang === 'hi'
                  ? 'टीम के लिए संदेश (उदा. बढ़िया ऐप!)'
                  : 'Short note for the developers (e.g. Keep building!)'
            }
            className="gt-input text-xs"
          />
        </section>

        {/* Primary Demo Checkout Button */}
        <button
          type="submit"
          disabled={processing || !isAmountValid}
          className="gt-btn gt-btn-pink w-full !min-h-[54px] text-sm font-extrabold shrink-0 disabled:opacity-50"
        >
          {processing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                {lang === 'mr'
                  ? 'डेमो प्रक्रिया सुरू…'
                  : lang === 'hi'
                    ? 'डेमो प्रक्रिया जारी…'
                    : 'Simulating Demo Payment…'}
              </span>
            </>
          ) : (
            <>
              <Heart className="w-4 h-4" />
              <span>
                {lang === 'mr'
                  ? `₹${numericAmount.toLocaleString('en-IN')} पाठवा (डेमो)`
                  : lang === 'hi'
                    ? `₹${numericAmount.toLocaleString('en-IN')} भेजें (डेमो)`
                    : `Pay ₹${numericAmount.toLocaleString('en-IN')} (Demo Only)`}
              </span>
            </>
          )}
        </button>

        {/* Session Demo Supporters Feed */}
        {sessionSupporters.length > 0 && (
          <section className="gt-card p-4 flex flex-col gap-2 shrink-0 mb-2">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
              {lang === 'mr'
                ? 'या सत्रातील डेमो समर्थक'
                : lang === 'hi'
                  ? 'इस सत्र के डेमो समर्थक'
                  : 'Recent Demo Supporters (This Session)'}
            </div>
            <div className="divide-y divide-[var(--line)]">
              {sessionSupporters.map((sup) => (
                <div key={sup.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[var(--ink)] truncate">
                      {sup.name} ·{' '}
                      <span className="text-[var(--muted)] font-semibold">{sup.methodLabel}</span>
                    </div>
                    {sup.note && (
                      <div className="text-[11px] font-medium text-[var(--muted)] truncate">
                        &ldquo;{sup.note}&rdquo;
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-extrabold text-[var(--green)] gt-num">
                      ₹{sup.amount.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] font-semibold text-[var(--muted)]">
                      {sup.timeLabel}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        </div>
      </form>

      {/* Demo Receipt Modal */}
      {activeReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Demo Payment Receipt"
          className="fixed inset-0 z-50 bg-[var(--ink)]/70 flex items-center justify-center p-4"
        >
          <div className="gt-card bg-[var(--white)] w-full max-w-[360px] lg:max-w-[460px] p-5 lg:p-6 flex flex-col gap-3.5 text-center">
            <div className="flex justify-end -mb-2">
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                aria-label="Close receipt"
                className="gt-icon-btn"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="w-14 h-14 rounded-full bg-[var(--green-soft)] text-[var(--green)] mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-[var(--yellow-soft)] text-[10px] font-extrabold text-[var(--ink)] mb-1.5">
                DEMO RECEIPT · NO REAL CHARGE
              </span>
              <h2 className="text-lg font-extrabold text-[var(--ink)]">
                {lang === 'mr'
                  ? 'खूप खूप धन्यवाद!'
                  : lang === 'hi'
                    ? 'बहुत-बहुत धन्यवाद!'
                    : 'Thank You for Supporting!'}
              </h2>
              <div className="text-2xl font-extrabold text-[var(--pink)] gt-num mt-1">
                ₹{activeReceipt.amount.toLocaleString('en-IN')}
              </div>
            </div>

            <div className="rounded-[14px] bg-[var(--cream)] border border-[var(--line)] p-3 text-left text-xs flex flex-col gap-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--muted)] font-semibold">Ref ID</span>
                <span className="font-extrabold text-[var(--ink)] gt-num">
                  {activeReceipt.receiptId}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--muted)] font-semibold">Method</span>
                <span className="font-extrabold text-[var(--ink)] truncate">
                  {activeReceipt.methodLabel}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--muted)] font-semibold">From</span>
                <span className="font-extrabold text-[var(--ink)] truncate">
                  {activeReceipt.name}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveReceipt(null)}
              className="gt-btn gt-btn-green w-full text-xs"
            >
              {lang === 'mr' ? 'पूर्ण झाले' : lang === 'hi' ? 'हो गया' : 'Done'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
