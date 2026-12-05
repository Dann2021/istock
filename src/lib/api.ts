import type {
  Achat,
  Article,
  AuthUser,
  Categorie,
  Client,
  DashboardData,
  Depense,
  EditorMagasinDetail,
  EditorMagasinSummary,
  EditorPlatformResume,
  Employe,
  Fournisseur,
  JournalItem,
  LicenceRecord,
  LicenceStatus,
  Magasin,
  Mouvement,
  TraceabilityArticle,
  TraceabilityEmploye,
  TraceabilityVente,
  Vente,
} from "./types";

export const TOKEN_STORAGE_KEY = "electrostock_token";
export const REFRESH_TOKEN_STORAGE_KEY = "electrostock_refresh_token";
export const EDITOR_TOKEN_STORAGE_KEY = "electrostock_editor_token";
export const EDITOR_REFRESH_TOKEN_STORAGE_KEY =
  "electrostock_editor_refresh_token";

export class ApiError extends Error {
  status: number;
  code?: string;
  erreurs?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    code?: string,
    erreurs?: Record<string, string>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.erreurs = erreurs;
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

export function setStoredRefreshToken(token: string | null): void {
  if (token) {
    localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  }
}

export function getStoredEditorToken(): string | null {
  return localStorage.getItem(EDITOR_TOKEN_STORAGE_KEY);
}

export function setStoredEditorToken(token: string | null): void {
  if (token) {
    localStorage.setItem(EDITOR_TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(EDITOR_TOKEN_STORAGE_KEY);
  }
}

export function getStoredEditorRefreshToken(): string | null {
  return localStorage.getItem(EDITOR_REFRESH_TOKEN_STORAGE_KEY);
}

export function setStoredEditorRefreshToken(token: string | null): void {
  if (token) {
    localStorage.setItem(EDITOR_REFRESH_TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(EDITOR_REFRESH_TOKEN_STORAGE_KEY);
  }
}

let inFlightStoreRefresh: Promise<string | null> | null = null;
let inFlightEditorRefresh: Promise<string | null> | null = null;

export async function refreshStoreAccessToken(): Promise<string | null> {
  const refreshTok = getStoredRefreshToken();
  if (!refreshTok) return null;
  if (!inFlightStoreRefresh) {
    inFlightStoreRefresh = (async () => {
      try {
        const res = await fetch("/api/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshTok }),
        });
        if (!res.ok) {
          setStoredToken(null);
          setStoredRefreshToken(null);
          return null;
        }
        const data = (await res.json()) as {
          token?: string;
          refresh_token?: string;
        };
        if (!data.token) return null;
        setStoredToken(data.token);
        if (data.refresh_token) setStoredRefreshToken(data.refresh_token);
        return data.token;
      } catch {
        return null;
      } finally {
        inFlightStoreRefresh = null;
      }
    })();
  }
  return inFlightStoreRefresh;
}

export async function refreshEditorAccessToken(): Promise<string | null> {
  const refreshTok = getStoredEditorRefreshToken();
  if (!refreshTok) return null;
  if (!inFlightEditorRefresh) {
    inFlightEditorRefresh = (async () => {
      try {
        const res = await fetch("/api/editeur/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshTok }),
        });
        if (!res.ok) {
          setStoredEditorToken(null);
          setStoredEditorRefreshToken(null);
          return null;
        }
        const data = (await res.json()) as {
          token?: string;
          refresh_token?: string;
        };
        if (!data.token) return null;
        setStoredEditorToken(data.token);
        if (data.refresh_token) setStoredEditorRefreshToken(data.refresh_token);
        return data.token;
      } catch {
        return null;
      } finally {
        inFlightEditorRefresh = null;
      }
    })();
  }
  return inFlightEditorRefresh;
}

async function request<T>(
  path: string,
  options: RequestInit & {
    tokenOverride?: string | null;
    noAuth?: boolean;
    _retried?: boolean;
  } = {},
): Promise<T> {
  const {
    tokenOverride,
    noAuth,
    _retried,
    headers: customHeaders,
    ...rest
  } = options;
  const headers = new Headers(customHeaders);
  if (rest.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (!noAuth) {
    const tok = tokenOverride !== undefined ? tokenOverride : getStoredToken();
    if (tok) {
      headers.set("Authorization", `Bearer ${tok}`);
    }
  }

  const res = await fetch(path, { ...rest, headers });

  if (
    res.status === 401 &&
    !noAuth &&
    !_retried &&
    !path.endsWith("/refresh")
  ) {
    if (tokenOverride !== undefined) {
      const nextEditorTok = await refreshEditorAccessToken();
      if (nextEditorTok) {
        return request<T>(path, {
          ...options,
          tokenOverride: nextEditorTok,
          _retried: true,
        });
      }
    } else {
      const nextTok = await refreshStoreAccessToken();
      if (nextTok) {
        return request<T>(path, { ...options, _retried: true });
      }
    }
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  let jsonParseFailed = false;
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      jsonParseFailed = true;
      parsed = { erreur: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      String(parsed.erreur ?? `Erreur HTTP ${res.status}`),
      res.status,
      parsed.code ? String(parsed.code) : undefined,
      parsed.erreurs as Record<string, string> | undefined,
    );
  }
  if (jsonParseFailed) {
    throw new ApiError(
      "Réponse serveur invalide (format JSON attendu).",
      res.status,
    );
  }
  return parsed as T;
}

export const api = {
  // Auth & Onboarding
  verifierCle: (cle: string) =>
    request<{
      valide: boolean;
      type: "vie" | "limitee";
      duree_mois: number | null;
      cle: string;
    }>("/api/auth/verifier-cle", {
      method: "POST",
      body: JSON.stringify({ cle }),
      noAuth: true,
    }),

  onboarding: (payload: {
    cle: string;
    nom: string;
    email: string;
    motdepasse: string;
    magasin_nom: string;
    magasin_adresse?: string;
    magasin_telephone?: string;
    secteur?: string;
  }) =>
    request<{
      token: string;
      refresh_token?: string;
      utilisateur: AuthUser;
      magasin: Magasin;
      licence: LicenceStatus;
    }>("/api/auth/onboarding", {
      method: "POST",
      body: JSON.stringify(payload),
      noAuth: true,
    }),

  connexion: (email: string, motdepasse: string) =>
    request<{
      token: string;
      refresh_token?: string;
      utilisateur: AuthUser;
      magasin: Magasin;
      licence: LicenceStatus;
    }>("/api/auth/connexion", {
      method: "POST",
      body: JSON.stringify({ email, motdepasse }),
      noAuth: true,
    }),

  deconnexion: (refreshToken?: string | null) =>
    request<{ deconnecte: boolean }>("/api/auth/deconnexion", {
      method: "POST",
      body: JSON.stringify({ refresh_token: refreshToken ?? null }),
    }),

  moi: () =>
    request<{
      utilisateur: AuthUser;
      magasin: Magasin;
      licence: LicenceStatus;
    }>("/api/auth/moi"),

  changerMotDePasse: (payload: {
    ancien_motdepasse: string;
    nouveau_motdepasse: string;
  }) =>
    request<{ modifie: boolean }>("/api/auth/changer-mot-de-passe", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Licence magasin
  licenceStatut: () => request<LicenceStatus>("/api/licence/statut"),

  renouvelerLicence: (cle: string) =>
    request<{ licence: LicenceStatus }>("/api/licences/renouveler", {
      method: "POST",
      body: JSON.stringify({ cle }),
    }),

  // Dashboard
  dashboard: () => request<DashboardData>("/api/dashboard"),

  // Magasin & Employés
  getMagasin: () => request<{ magasin: Magasin }>("/api/magasin"),

  updateMagasin: (payload: {
    nom: string;
    adresse?: string;
    telephone?: string;
    email?: string;
    nif_rccm?: string;
    pied_facture?: string;
    taux_tva?: number;
    logo?: string;
    devise?: string;
  }) =>
    request<{ magasin: Magasin }>("/api/magasin", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  listEmployes: () => request<{ employes: Employe[] }>("/api/employes"),

  createEmploye: (payload: {
    nom: string;
    email: string;
    motdepasse: string;
    role: "gerant" | "vendeur";
    poste: string;
    salaire?: number | null;
  }) =>
    request<{ employe: Employe }>("/api/employes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateEmploye: (
    id: number,
    payload: Partial<{
      actif: boolean;
      role: "gerant" | "vendeur";
      poste: string;
      salaire: number | null;
      motdepasse: string;
    }>,
  ) =>
    request<{ employe: Employe }>(`/api/employes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Catégories, Fournisseurs, Clients
  listCategories: () => request<{ categories: Categorie[] }>("/api/categories"),

  createCategorie: (nom: string) =>
    request<{ categorie: Categorie }>("/api/categories", {
      method: "POST",
      body: JSON.stringify({ nom }),
    }),

  deleteCategorie: (id: number) =>
    request<{ supprime: boolean }>(`/api/categories/${id}`, {
      method: "DELETE",
    }),

  listFournisseurs: () =>
    request<{ fournisseurs: Fournisseur[] }>("/api/fournisseurs"),

  createFournisseur: (payload: {
    nom: string;
    telephone?: string;
    adresse?: string;
  }) =>
    request<{ fournisseur: Fournisseur }>("/api/fournisseurs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateFournisseur: (
    id: number,
    payload: { nom: string; telephone?: string; adresse?: string },
  ) =>
    request<{ fournisseur: Fournisseur }>(`/api/fournisseurs/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteFournisseur: (id: number) =>
    request<{ supprime: boolean }>(`/api/fournisseurs/${id}`, {
      method: "DELETE",
    }),

  listClients: () => request<{ clients: Client[] }>("/api/clients"),

  listClientVentes: (id: number) =>
    request<{ client: Client; ventes: Vente[] }>(`/api/clients/${id}/ventes`),

  createClient: (payload: {
    nom: string;
    telephone?: string;
    email?: string;
    adresse?: string;
  }) =>
    request<{ client: Client }>("/api/clients", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateClient: (
    id: number,
    payload: {
      nom: string;
      telephone?: string;
      email?: string;
      adresse?: string;
    },
  ) =>
    request<{ client: Client }>(`/api/clients/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteClient: (id: number) =>
    request<{ supprime: boolean }>(`/api/clients/${id}`, { method: "DELETE" }),

  // Articles & Stock
  listArticles: (params?: {
    q?: string;
    categorie_id?: string;
    stock_bas?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set("q", params.q);
    if (params?.categorie_id) qs.set("categorie_id", params.categorie_id);
    if (params?.stock_bas) qs.set("stock_bas", "1");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ articles: Article[] }>(`/api/articles${suffix}`);
  },

  createArticle: (payload: {
    nom: string;
    reference: string;
    code_barres?: string;
    categorie_id?: number | null;
    prix_achat: number;
    prix_vente: number;
    quantite: number;
    seuil_alerte: number;
    imei_ou_serie?: string;
  }) =>
    request<{ article: Article }>("/api/articles", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateArticle: (
    id: number,
    payload: {
      nom: string;
      reference: string;
      code_barres?: string;
      categorie_id?: number | null;
      prix_achat: number;
      prix_vente: number;
      quantite: number;
      seuil_alerte: number;
      imei_ou_serie?: string;
    },
  ) =>
    request<{ article: Article }>(`/api/articles/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteArticle: (id: number) =>
    request<{ supprime: boolean }>(`/api/articles/${id}`, { method: "DELETE" }),

  listMouvements: (params?: { article_id?: string; type?: string }) => {
    const qs = new URLSearchParams();
    if (params?.article_id) qs.set("article_id", params.article_id);
    if (params?.type) qs.set("type", params.type);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ mouvements: Mouvement[] }>(`/api/mouvements${suffix}`);
  },

  ajusterStock: (payload: {
    article_id: number;
    type: "entree" | "sortie" | "ajustement" | "retour";
    quantite: number;
    motif: string;
  }) =>
    request<{ article: Article }>("/api/mouvements/ajustement", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Ventes
  listVentes: (params?: { statut?: string; debut?: string; fin?: string }) => {
    const qs = new URLSearchParams();
    if (params?.statut) qs.set("statut", params.statut);
    if (params?.debut) qs.set("debut", params.debut);
    if (params?.fin) qs.set("fin", params.fin);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{ ventes: Vente[] }>(`/api/ventes${suffix}`);
  },

  getVente: (id: number) => request<{ vente: Vente }>(`/api/ventes/${id}`),

  createVente: (payload: {
    client_id?: number | null;
    remise?: number;
    montant_recu?: number | null;
    note?: string;
    mode_paiement: string;
    lignes: Array<{
      article_id: number;
      quantite: number;
      prix_unitaire?: number;
    }>;
  }) =>
    request<{ vente: Vente }>("/api/ventes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  annulerVente: (id: number, motif: string) =>
    request<{ vente: Vente }>(`/api/ventes/${id}/annuler`, {
      method: "POST",
      body: JSON.stringify({ motif }),
    }),

  // Achats & Dépenses
  listAchats: () => request<{ achats: Achat[] }>("/api/achats"),

  createAchat: (payload: {
    fournisseur_id?: number | null;
    statut?: "recu" | "en_attente";
    lignes: Array<{ article_id: number; quantite: number; prix_achat: number }>;
  }) =>
    request<{ achat: Achat }>("/api/achats", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  recevoirAchat: (id: number) =>
    request<{ achat: Achat }>(`/api/achats/${id}/recevoir`, {
      method: "PATCH",
    }),

  annulerAchat: (id: number) =>
    request<{ achat: Achat }>(`/api/achats/${id}/annuler`, {
      method: "PATCH",
    }),

  listDepenses: () => request<{ depenses: Depense[] }>("/api/depenses"),

  createDepense: (payload: {
    libelle: string;
    montant: number;
    categorie: string;
    date?: string;
  }) =>
    request<{ depense: Depense }>("/api/depenses", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteDepense: (id: number) =>
    request<{ supprime: boolean }>(`/api/depenses/${id}`, { method: "DELETE" }),

  // Traçabilité & Journal
  tracabiliteArticle: (id: number) =>
    request<TraceabilityArticle>(`/api/tracabilite/articles/${id}`),

  tracabiliteEmploye: (
    id: number,
    params?: { debut?: string; fin?: string },
  ) => {
    const qs = new URLSearchParams();
    if (params?.debut) qs.set("debut", params.debut);
    if (params?.fin) qs.set("fin", params.fin);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<TraceabilityEmploye>(
      `/api/tracabilite/employes/${id}${suffix}`,
    );
  },

  tracabiliteVente: (id: number) =>
    request<TraceabilityVente>(`/api/tracabilite/ventes/${id}`),

  listJournal: (params?: {
    employe_id?: string;
    action?: string;
    entite?: string;
    debut?: string;
    fin?: string;
    page?: number;
    limite?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.employe_id) qs.set("employe_id", params.employe_id);
    if (params?.action) qs.set("action", params.action);
    if (params?.entite) qs.set("entite", params.entite);
    if (params?.debut) qs.set("debut", params.debut);
    if (params?.fin) qs.set("fin", params.fin);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.limite) qs.set("limite", String(params.limite));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<{
      total: number;
      page: number;
      limite: number;
      items: JournalItem[];
    }>(`/api/journal${suffix}`);
  },

  downloadCsvExport: async (
    type: "ventes" | "depenses" | "stock" | "journal" | "clients",
    debut?: string,
    fin?: string,
  ) => {
    const qs = new URLSearchParams({ type });
    if (debut) qs.set("debut", debut);
    if (fin) qs.set("fin", fin);
    const urlPath = `/api/rapports/export.csv?${qs.toString()}`;
    let tok = getStoredToken();
    let res = await fetch(urlPath, {
      headers: tok ? { Authorization: `Bearer ${tok}` } : {},
    });
    if (res.status === 401) {
      tok = await refreshStoreAccessToken();
      if (tok) {
        res = await fetch(urlPath, {
          headers: { Authorization: `Bearer ${tok}` },
        });
      }
    }
    if (!res.ok) {
      const errText = await res.text();
      throw new ApiError(
        errText || "Impossible de générer le fichier CSV.",
        res.status,
      );
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${type}-export.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Panneau Éditeur
  editeurEtat: () =>
    request<{ configured: boolean; env_managed: boolean }>(
      "/api/editeur/etat",
      { noAuth: true },
    ),

  editeurInitialiser: (passcode: string) =>
    request<{ configured: boolean; token: string; refresh_token?: string }>(
      "/api/editeur/initialiser",
      {
        method: "POST",
        body: JSON.stringify({ passcode }),
        noAuth: true,
      },
    ),

  editeurConnexion: (passcode: string) =>
    request<{ token: string; refresh_token?: string; role: string }>(
      "/api/editeur/connexion",
      {
        method: "POST",
        body: JSON.stringify({ passcode }),
        noAuth: true,
      },
    ),

  editeurDeconnexion: (
    editorToken: string | null,
    refreshToken?: string | null,
  ) =>
    request<{ deconnecte: boolean }>("/api/editeur/deconnexion", {
      method: "POST",
      body: JSON.stringify({ refresh_token: refreshToken ?? null }),
      tokenOverride: editorToken ?? undefined,
    }),

  editeurListLicences: (editorToken: string) =>
    request<{ licences: LicenceRecord[] }>("/api/editeur/licences", {
      tokenOverride: editorToken,
    }),

  editeurGenererLicence: (
    editorToken: string,
    payload: { type: "vie" | "limitee"; duree_mois?: number },
  ) =>
    request<{ licence: LicenceRecord }>("/api/editeur/licences", {
      method: "POST",
      body: JSON.stringify(payload),
      tokenOverride: editorToken,
    }),

  editeurRevoquerLicence: (editorToken: string, id: number) =>
    request<{ licence: LicenceRecord }>(
      `/api/editeur/licences/${id}/revoquer`,
      {
        method: "PATCH",
        tokenOverride: editorToken,
      },
    ),

  editeurProlongerLicence: (editorToken: string, id: number, mois: number) =>
    request<{ licence: LicenceRecord }>(
      `/api/editeur/licences/${id}/prolonger`,
      {
        method: "PATCH",
        body: JSON.stringify({ mois }),
        tokenOverride: editorToken,
      },
    ),

  editeurSupprimerLicence: (editorToken: string, id: number) =>
    request<{ supprime: boolean }>(`/api/editeur/licences/${id}`, {
      method: "DELETE",
      tokenOverride: editorToken,
    }),

  editeurListMagasins: (editorToken: string) =>
    request<{ resume: EditorPlatformResume; magasins: EditorMagasinSummary[] }>(
      "/api/editeur/magasins",
      { tokenOverride: editorToken },
    ),

  editeurDetailMagasin: (editorToken: string, id: number) =>
    request<EditorMagasinDetail>(`/api/editeur/magasins/${id}`, {
      tokenOverride: editorToken,
    }),

  editeurCreerMagasin: (
    editorToken: string,
    payload: {
      magasin_nom: string;
      adresse?: string;
      telephone?: string;
      devise?: string;
      secteur?: string;
      nom: string;
      email: string;
      motdepasse: string;
      type_licence: "vie" | "limitee";
      duree_mois?: number;
    },
  ) =>
    request<EditorMagasinDetail>("/api/editeur/magasins", {
      method: "POST",
      body: JSON.stringify(payload),
      tokenOverride: editorToken,
    }),

  editeurModifierMagasin: (
    editorToken: string,
    id: number,
    payload: {
      nom: string;
      adresse?: string;
      telephone?: string;
      devise?: string;
    },
  ) =>
    request<EditorMagasinDetail>(`/api/editeur/magasins/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
      tokenOverride: editorToken,
    }),

  editeurBasculerSuspensionMagasin: (
    editorToken: string,
    id: number,
    suspendu: boolean,
  ) =>
    request<EditorMagasinDetail>(`/api/editeur/magasins/${id}/suspension`, {
      method: "PATCH",
      body: JSON.stringify({ suspendu }),
      tokenOverride: editorToken,
    }),

  editeurResetMdpPatron: (
    editorToken: string,
    id: number,
    motdepasse: string,
  ) =>
    request<{ ok: boolean }>(`/api/editeur/magasins/${id}/patron-motdepasse`, {
      method: "PATCH",
      body: JSON.stringify({ motdepasse }),
      tokenOverride: editorToken,
    }),

  editeurAttribuerLicenceMagasin: (
    editorToken: string,
    id: number,
    payload: { type: "vie" | "limitee"; duree_mois?: number },
  ) =>
    request<EditorMagasinDetail>(`/api/editeur/magasins/${id}/licence`, {
      method: "POST",
      body: JSON.stringify(payload),
      tokenOverride: editorToken,
    }),

  editeurSupprimerMagasin: (editorToken: string, id: number) =>
    request<{ supprime: boolean; id: number; nom: string }>(
      `/api/editeur/magasins/${id}`,
      {
        method: "DELETE",
        tokenOverride: editorToken,
      },
    ),
};
