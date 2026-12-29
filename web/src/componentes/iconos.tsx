import { Banknote, Briefcase, Bus, Car, CreditCard, Droplets, Dumbbell, Gift, GraduationCap, HandCoins, HeartPulse, House, Landmark, PawPrint, PiggyBank, Plane, Repeat, Shirt, ShieldCheck, ShoppingCart, Smartphone, Tag, Target, Ticket, Users, Wallet, Wifi, Zap, ArrowLeftRight, type LucideIcon } from 'lucide-react';
const MAPA: Record<string, LucideIcon> = {
  salario: Banknote, negocio: Briefcase, regalo: Gift, comida: ShoppingCart, casa: House, transporte: Bus, salud: HeartPulse, educacion: GraduationCap, ropa: Shirt, ocio: Ticket, servicios: Zap, telefono: Smartphone, familia: Users, mascota: PawPrint, viaje: Plane, banco: Landmark, etiqueta: Tag,
  efectivo: Wallet, ahorro: PiggyBank, tarjeta: CreditCard, alquiler: House, electricidad: Zap, agua: Droplets, internet: Wifi, prestamo: HandCoins, suscripcion: Repeat, emergencia: ShieldCheck, vivienda: House, vehiculo: Car, deporte: Dumbbell, transferencia: ArrowLeftRight, pago_capital: HandCoins, desembolso: HandCoins, otro: Target,
};
export function Icono({ de, tam = 20 }: { de: string | null | undefined; tam?: number }) {
  const I = MAPA[de ?? ''] ?? Tag;
  return <span className="icono" aria-hidden="true"><I size={tam} strokeWidth={1.8} /></span>;
}
export function Logo({ tam = 34 }: { tam?: number }) {
  return <svg width={tam} height={tam} viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#064E35" /><circle cx="32" cy="32" r="19" fill="none" stroke="#FFF9ED" strokeWidth="4" strokeDasharray="92 28" strokeLinecap="round" transform="rotate(-38 32 32)" /><path d="M23 34l7 7 19-21" fill="none" stroke="#D6AE52" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
