import { BrandLogo } from "@/src/components/BrandLogo";
import { Button } from "@/src/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/src/components/ui/card";
import { Input } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/select";
import { useAuth } from "@/src/contexts/AuthContext";
import { api, ApiError } from "@/src/lib/api";
import { STORE_SECTORS } from "@/src/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, CheckCircle2, KeyRound } from "lucide-react";
import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";

const onboardingSchema = z.object({
  cle: z.string().min(6, "Clé d'activation requise."),
  nom: z.string().min(2, "Nom complet du patron requis."),
  email: z.string().trim().email("Adresse e-mail invalide."),
  motdepasse: z.string().min(8, "Minimum 8 caractères requis."),
  magasin_nom: z.string().min(2, "Nom du magasin requis."),
  secteur: z.string().optional(),
  magasin_adresse: z.string().optional(),
  magasin_telephone: z.string().optional(),
});

type OnboardingValues = z.infer<typeof onboardingSchema>;

export const OnboardingPage: React.FC = () => {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const [step, setStep] = useState<1 | 2>(1);
  const [keyInfo, setKeyInfo] = useState<{
    cle: string;
    type: "vie" | "limitee";
    duree_mois: number | null;
  } | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [checkingKey, setCheckingKey] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: { secteur: "general" },
  });

  const handleVerifyKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyError(null);
    if (keyInput.trim().length < 6) {
      setKeyError("Veuillez saisir une clé d'activation valide.");
      return;
    }
    setCheckingKey(true);
    try {
      const res = await api.verifierCle(keyInput.trim());
      setKeyInfo({ cle: res.cle, type: res.type, duree_mois: res.duree_mois });
      setValue("cle", res.cle);
      setStep(2);
    } catch (err) {
      setKeyError(err instanceof ApiError ? err.message : "Clé invalide.");
    } finally {
      setCheckingKey(false);
    }
  };

  const onSubmit = async (values: OnboardingValues) => {
    try {
      const res = await api.onboarding(values);
      setSession(res);
      toast.success("Magasin activé et compte patron créé.");
      navigate("/");
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Erreur lors de l'activation.",
      );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-main)]">
      <header className="flex h-16 items-center justify-between px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <BrandLogo />
        <Button variant="outline" size="sm" asChild>
          <Link to="/connexion">
            <ArrowLeft className="h-3.5 w-3.5" />
            Retour à la connexion
          </Link>
        </Button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <div className="flex items-center gap-2 text-xs font-medium text-[#4f6bff]">
              <span>Étape {step} sur 2</span>
              <span>·</span>
              <span>Activation de licence commerciale</span>
            </div>
            <CardTitle className="text-xl">
              {step === 1
                ? "Vérifier votre clé d'activation"
                : "Créer le compte patron & le magasin"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {step === 1 ? (
              <form onSubmit={handleVerifyKey} className="space-y-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Saisissez la clé fournie par l&apos;éditeur. Une clé ne peut
                  être utilisée qu&apos;une seule fois pour initialiser un
                  magasin.
                </p>

                {keyError && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-600 dark:text-rose-300">
                    {keyError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-sm font-medium" htmlFor="cle_input">
                    Clé d&apos;activation
                  </label>
                  <Input
                    id="cle_input"
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value.toUpperCase())}
                    placeholder="Ex. ELTC-12M-DEMO-0001"
                    className="font-mono uppercase"
                  />
                </div>

                <Button type="submit" className="w-full" disabled={checkingKey}>
                  <KeyRound className="h-4 w-4" />
                  {checkingKey ? "Vérification…" : "Vérifier la clé"}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                {keyInfo && (
                  <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <CheckCircle2 className="h-4 w-4" />
                      Clé valide :{" "}
                      <span className="font-mono">{keyInfo.cle}</span>
                    </span>
                    <span className="text-xs">
                      {keyInfo.type === "vie"
                        ? "Licence à vie"
                        : `Limitée (${keyInfo.duree_mois} mois)`}
                    </span>
                  </div>
                )}

                <input type="hidden" {...register("cle")} />

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Nom du patron</label>
                    <Input
                      placeholder="Ornella Mba Ondo"
                      {...register("nom")}
                    />
                    {errors.nom && (
                      <p className="text-xs text-rose-500">
                        {errors.nom.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      E-mail de connexion
                    </label>
                    <Input
                      type="email"
                      placeholder="patron@magasin.ga"
                      {...register("email")}
                    />
                    {errors.email && (
                      <p className="text-xs text-rose-500">
                        {errors.email.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">
                    Mot de passe (min. 8 caractères)
                  </label>
                  <Input
                    type="password"
                    placeholder="••••••••"
                    {...register("motdepasse")}
                  />
                  {errors.motdepasse && (
                    <p className="text-xs text-rose-500">
                      {errors.motdepasse.message}
                    </p>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      Nom du magasin / commerce
                    </label>
                    <Input
                      placeholder="Ex. Maison Ogooué"
                      {...register("magasin_nom")}
                    />
                    {errors.magasin_nom && (
                      <p className="text-xs text-rose-500">
                        {errors.magasin_nom.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      Secteur d&apos;activité
                    </label>
                    <NativeSelect {...register("secteur")}>
                      {STORE_SECTORS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Adresse</label>
                    <Input
                      placeholder="Libreville, Gabon"
                      {...register("magasin_adresse")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Téléphone</label>
                    <Input
                      placeholder="+241 06 XX XX XX"
                      {...register("magasin_telephone")}
                    />
                  </div>
                </div>

                <div className="flex gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep(1)}
                  >
                    Retour
                  </Button>
                  <Button
                    type="submit"
                    className="flex-1"
                    disabled={isSubmitting}
                  >
                    {isSubmitting
                      ? "Activation en cours…"
                      : "Activer et démarrer"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
};
