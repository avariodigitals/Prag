'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ShoppingCart, X } from 'lucide-react';
import { useCart } from '@/lib/CartContext';
import type { SiteSettings } from '@/lib/woocommerce';

const FALLBACK_MENU = [
  { label: 'Stabilizer', link: '/products/voltage-stabilizers' },
  { label: 'Inverter', link: '/products/inverters' },
  { label: 'Solar', link: '/products/solar' },
  { label: 'Batteries', link: '/products/batteries' },
];

export default function MobileMenu({ open, onClose, settings }: { open: boolean; onClose: () => void; settings?: SiteSettings }) {
  const { count } = useCart();
  const menu = settings?.header_menu?.length ? settings.header_menu : FALLBACK_MENU;

  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/30 z-40" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed top-0 left-0 z-50 w-80 bg-white shadow-xl h-full overflow-y-auto">
        <div className="p-4 flex flex-col gap-6">
          {/* Logo + Close */}
          <div className="flex items-center justify-between">
            <Link href="/" prefetch={false} onClick={onClose}>
              <Image src="/Prag Logo.png" alt="PRAG" width={100} height={30} className="h-8 w-auto" />
            </Link>
            <button onClick={onClose} className="p-1" aria-label="Close menu">
              <X className="w-5 h-5 text-[#71717b]" />
            </button>
          </div>

          {/* Nav categories */}
          <div className="flex flex-col gap-2">
            {menu.map(({ label, link }) => {
              const isExternal = /^https?:\/\//i.test(link);
              const cls = "self-stretch p-4 rounded-[10px] text-[#71717b] text-lg font-bold font-['Onest'] hover:bg-stone-50 transition-colors";
              return isExternal ? (
                <a key={link} href={link} target="_blank" rel="noopener noreferrer" onClick={onClose} className={cls}>{label}</a>
              ) : (
                <Link key={link} href={link} onClick={onClose} className={cls}>{label}</Link>
              );
            })}
          </div>

          {/* Divider + secondary links */}
          <div className="pt-3 border-t border-black/10 flex flex-col gap-2">
            {/* Saved items */}
            <Link
              href="/wishlist"
              onClick={onClose}
              className="h-12 px-4 py-3 rounded-[10px] flex items-center gap-3 hover:bg-stone-50 transition-colors"
            >
              <svg className="w-6 h-6 text-[#71717b] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
              <span className="text-[#71717b] text-lg font-bold font-['Onest']">Saved items</span>
            </Link>

            {/* Cart */}
            <Link
              href="/cart"
              onClick={onClose}
              className="h-12 px-4 py-3 rounded-[10px] flex items-center gap-3 hover:bg-stone-50 transition-colors"
            >
              <div className="relative">
                <ShoppingCart className="w-6 h-6 text-[#71717b]" />
                {count > 0 && (
                  <span className="absolute -top-1 -right-1 bg-sky-700 text-white text-[9px] font-bold w-4 h-4 flex items-center justify-center rounded-full">
                    {count}
                  </span>
                )}
              </div>
              <span className="text-[#71717b] text-lg font-bold font-['Onest']">Cart</span>
            </Link>

            {/* Hotline */}
            <a
              href="https://wa.me/2348032170129"
              target="_blank"
              rel="noopener noreferrer"
              className="h-12 px-4 py-3 rounded-[10px] flex items-center gap-3 hover:bg-stone-50 transition-colors"
            >
              <svg className="w-6 h-6 text-[#71717b] shrink-0" viewBox="0 0 24 24" fill="currentColor">
                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
              </svg>
              <div className="flex flex-col">
                <span className="text-[#71717b] text-lg font-bold font-['Onest']">Hotline</span>
                <span className="text-[#71717b] text-lg font-medium font-['Onest']">+2348032170129</span>
              </div>
            </a>

            {/* Login or Register */}
            <Link
              href="/login"
              onClick={onClose}
              className="h-12 px-4 py-3 rounded-[10px] flex items-center gap-3 hover:bg-stone-50 transition-colors"
            >
              <svg className="w-6 h-6 text-[#71717b] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <circle cx="12" cy="8" r="3" />
                <path d="M6.168 18.849A4 4 0 0 1 10 16h4a4 4 0 0 1 3.832 2.849" />
              </svg>
              <span className="text-[#71717b] text-lg font-medium font-['Onest'] leading-4">Login or Register</span>
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
