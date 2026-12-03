import { BrandLogo } from "@/src/components/BrandLogo";
import { PWAInstallButton } from "@/src/components/PWAInstallButton";
import { Button } from "@/src/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/src/components/ui/card";
import { Input } from "@/src/components/ui/input";
import { useAuth } from "@/src/contexts/AuthContext";
import { useTheme } from "@/src/contexts/ThemeContext";
import { api, ApiError } from "@/src/lib/api";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowRight,
  KeyRound,
  Moon,
  ShieldCheck,
  ShieldUser,
  Sun,
} from "lucide-react";
import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";

const loginSchema = z.object({
  email: z.string().trim().email("Adresse e-mail invalide."),
  motdepasse: z.string().min(6, "Mot de passe requis (6 caractères minimum)."),
});

type LoginValues = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  {
    label: "Patron",
    email: "patron@electrotech.ga",
    roleDesc: "Accès total & équipe",
  },
  {
    label: "Gérant",
    email: "gerant@electrotech.ga",
    roleDesc: "Stock, achats & audit",
  },
  {
    label: "Caisse",
    email: "caisse1@electrotech.ga",
    roleDesc: "Caisse & ses ventes",
  },
];

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", motdepasse: "" },
  });

  const onSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      const res = await api.connexion(values.email, values.motdepasse);
      setSession(res);
      toast.success(`Bienvenue, ${res.utilisateur.nom}`);
      navigate("/");
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Connexion impossible.";
      setServerError(msg);
    }
  };

  const fillDemo = (email: string) => {
    setValue("email", email, { shouldValidate: true });
    setValue("motdepasse", "Demo@2026!", { shouldValidate: true });
    setServerError(null);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-main)]">
      <header className="flex h-16 items-center justify-between gap-4 px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900">
        <BrandLogo />
        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            variant="outline"
            size="icon"
            aria-label="Console administrateur"
            asChild
          >
            <Link to="/editeur">
              <ShieldUser className="h-4 w-4" />
            </Link>
          </Button>
          <PWAInstallButton compact />
          <Button
            variant="outline"
            size="icon"
            onClick={toggleTheme}
            aria-label="Basculer le thème"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link to="/activation">
              <KeyRound className="h-3.5 w-3.5" />
              Activer une licence
            </Link>
          </Button>
        </div>
      </header>

      <main className="flex-1 grid lg:grid-cols-2 max-w-6xl w-full mx-auto items-center gap-12 px-6 py-12">
        <section className="space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-[#4f6bff]">
              Gestion commerciale & traçabilité · Gabon · FCFA (XAF)
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 max-w-xl">
              Pilotez votre commerce ou magasin en toute transparence.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 max-w-lg leading-relaxed">
              Ventes en caisse, gestion des stocks, factures PDF, achats
              fournisseurs, bénéfices nets et journal d&apos;audit immuable par
              employé.
            </p>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
            {/*<p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Comptes de démonstration (boutique exemple · mot de passe :
              Demo@2026!)
            </p>*/}
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Pour obtenir une licence, contactez-nous par WhatsApp au{" "}
              <a
                href="https://wa.me/24177181090?text=Bonjour%20!%20Je%20souhaite%20obtenir%20une%20licence%20iStock."
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#4f6bff] hover:underline"
              >
                +241 77 18 10 90
              </a>
            </p>
            {/*<div className="grid sm:grid-cols-3 gap-2.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => fillDemo(acc.email)}
                  className="text-left rounded-lg border border-slate-200 bg-white p-3 hover:border-[#4f6bff] transition-colors dark:border-slate-800 dark:bg-slate-900 dark:hover:border-[#4f6bff] cursor-pointer"
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {acc.label}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {acc.roleDesc}
                  </div>
                </button>
              ))}
            </div>*/}
          </div>
        </section>

        <Card className="w-full max-w-md mx-auto">
          <CardHeader>
            <CardTitle>Connexion à votre magasin</CardTitle>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Identifiez-vous avec votre compte patron, gérant ou caisse.
            </p>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {serverError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-600 dark:text-rose-300"
                >
                  {serverError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-sm font-medium" htmlFor="email">
                  Adresse e-mail
                </label>
                <Input
                  id="email"
                  type="email"
                  placeholder="nom@boutique.ga"
                  autoComplete="email"
                  {...register("email")}
                />
                {errors.email && (
                  <p className="text-xs text-rose-500">
                    {errors.email.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-medium" htmlFor="motdepasse">
                  Mot de passe
                </label>
                <Input
                  id="motdepasse"
                  type="password"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  {...register("motdepasse")}
                />
                {errors.motdepasse && (
                  <p className="text-xs text-rose-500">
                    {errors.motdepasse.message}
                  </p>
                )}
              </div>

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "Connexion en cours…" : "Se connecter"}
                <ArrowRight className="h-4 w-4" />
              </Button>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#4f6bff]" />
                  Licence vérifiée automatiquement
                </span>
                <Link
                  to="/activation"
                  className="text-[#4f6bff] hover:underline font-medium"
                >
                  Nouveau magasin ?
                </Link>
              </div>
            </form>
          </CardContent>
        </Card>
      </main>
    </div>
  );
};
