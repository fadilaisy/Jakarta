import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/rubik/700.css";
import "./globals.css";

export const metadata = {
  title: "Drop City",
  description: "A gasless tUSD8 airdrop on QDay Aevum testnet, run by AI agents.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
