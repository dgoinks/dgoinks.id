import { Compass, Home, Package, UserCircle } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import type { AppRoute, AuthenticatedUser } from '../shared/ecosystem';
import { useLocalizedCopy } from '../utils/languageContext';

interface NotFoundPageProps {
  authUser: AuthenticatedUser | null;
  onNavigate: (route: AppRoute) => void;
}

export function NotFoundPage({ authUser, onNavigate }: NotFoundPageProps) {
  const { bi } = useLocalizedCopy();

  return (
    <div className="min-h-[75vh] flex items-center justify-center bg-[#FAFFF4] px-4 py-12 sm:py-16">
      <div className="w-full max-w-lg">
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[16px] bg-[#DDF2C5] text-[#28643B] border border-[#DCE8D0]">
            <Compass className="h-7 w-7" aria-hidden="true" />
          </div>

          <p className="mt-4 text-xs font-bold uppercase tracking-wider text-[#28643B]">
            404 · DGOINKS
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-bold text-[#17211B]">
            {bi('Halaman Tidak Ditemukan', 'Page Not Found')}
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#5A695E]">
            {bi(
              'Tautan yang Anda buka tidak tersedia atau sudah dipindahkan. Silakan kembali ke Beranda DGOINKS atau jelajahi katalog produk resmi PT AINK JAYA SEJAHTERA.',
              'The page or link you opened does not exist or has moved. Return to the DGOINKS home page or browse official PT AINK JAYA SEJAHTERA products.'
            )}
          </p>

          <div className="mt-6 flex flex-col sm:flex-row justify-center gap-3">
            <Button variant="deep" size="md" onClick={() => onNavigate('home')}>
              <Home className="h-4 w-4" aria-hidden="true" />
              {bi('Kembali ke Beranda', 'Back to Home')}
            </Button>
            <Button variant="outline" size="md" onClick={() => onNavigate('products')}>
              <Package className="h-4 w-4" aria-hidden="true" />
              {bi('Katalog Produk', 'Product Catalog')}
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => onNavigate(authUser ? 'portal' : 'login')}
            >
              <UserCircle className="h-4 w-4" aria-hidden="true" />
              {authUser ? bi('Portal Saya', 'My Portal') : bi('Masuk', 'Sign In')}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
