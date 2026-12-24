import './globals.css';

export const metadata = {
  title: 'PowerTurn — India Energy Stack Adapter Console',
  description: 'HES CSV to IES MeterData v0.6 mapping, official OBIS validation, Ed25519 signing, theft auditing, and DPDP consent exchange.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
