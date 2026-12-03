import { usePWAInstall } from "@/src/hooks/usePWAInstall";
import { Download, Smartphone } from "lucide-react";
import React, { useState } from "react";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleClick()}
        title="Installer l'application (PWA)"
      >
        {isIOS ? (
          <Smartphone className="h-3.5 w-3.5" />
        ) : (
          <Download className="h-3.5 w-3.5" />
        )}
        <span className={compact ? "hidden sm:inline" : ""}>
          {isInstallable ? "Installer l'app" : "App PWA"}
        </span>
      </Button>

      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Installer iStock (PWA)</DialogTitle>
            <DialogDescription>
              Utilisez l&apos;application directement depuis votre écran
              d&apos;accueil ou votre bureau, même avec une connexion instable.
            </DialogDescription>
          </DialogHeader>

          {isIOS ? (
            <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
              <li>
                Appuyez sur le bouton <strong>Partager</strong> dans la barre de
                Safari.
              </li>
              <li>
                Faites défiler vers le bas et choisissez{" "}
                <strong>Sur l&apos;écran d&apos;accueil</strong>.
              </li>
              <li>
                Validez avec <strong>Ajouter</strong> pour lancer ÉlectroStock
                Pro en mode autonome.
              </li>
            </ol>
          ) : (
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
              <p>
                Pour installer l&apos;application sur Android, Windows ou macOS
                :
              </p>
              <ol className="space-y-2 list-decimal pl-5">
                <li>
                  Ouvrez l&apos;application dans un onglet navigateur autonome
                  (hors cadre d&apos;aperçu si besoin).
                </li>
                <li>
                  Cliquez sur l&apos;icône <strong>Installer</strong> dans la
                  barre d&apos;adresse Chrome / Edge, ou ouvrez le menu puis
                  choisissez <strong>Installer iStock</strong>.
                </li>
              </ol>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setGuideOpen(false)}
            >
              Fermer
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
