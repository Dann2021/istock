export type UserRole = 'patron' | 'gerant' | 'vendeur';
export type ModePaiement = 'especes' | 'mobile_money' | 'carte' | 'virement';
export type StatutVente = 'validee' | 'annulee';
export type TypeMouvement = 'entree' | 'sortie' | 'ajustement' | 'retour' | 'annulation';
export type TypeLicence = 'vie' | 'limitee';

export interface AuthUser {
  user_id: number;
  employe_id: number;
  magasin_id: number;
  nom: string;
  email: string;
  role: UserRole;
  poste?: string;
}

export interface Magasin {
  id: number;
  nom: string;
  adresse: string;
  telephone: string;
  email?: string;
  nif_rccm?: string;
  pied_facture?: string;
  taux_tva?: number;
  logo: string;
  devise: string;
  patron_id: number;
  created_at?: string;
}

export interface LicenceRecord {
  id: number;
  cle: string;
  magasin_id: number | null;
  magasin_nom?: string | null;
  magasin_devise?: string | null;
  type: TypeLicence;
  duree_mois: number | null;
  date_activation: string | null;
  date_expiration: string | null;
  active: number;
  created_at?: string;
}

export interface LicenceStatus {
  statut: 'valide' | 'bientot_expiree' | 'expiree' | 'revoquee' | 'absente';
  lecture_seule: boolean;
  alerte_expiration: boolean;
  jours_restants: number | null;
  message: string;
  licence: LicenceRecord | null;
}

export interface Employe {
  id: number;
  user_id: number;
  magasin_id: number;
  nom: string;
  email: string;
  role: UserRole;
  actif: number;
  poste: string;
  salaire: number | null;
  date_embauche: string;
}

export interface Categorie {
  id: number;
  nom: string;
  magasin_id: number;
}

export interface Fournisseur {
  id: number;
  nom: string;
  telephone: string;
  adresse: string;
  magasin_id: number;
}

export interface Client {
  id: number;
  nom: string;
  telephone: string;
  email?: string;
  adresse?: string;
  nb_achats?: number;
  total_depense?: number;
  magasin_id: number;
}

export interface Article {
  id: number;
  nom: string;
  reference: string;
  code_barres: string;
  categorie_id: number | null;
  categorie_nom?: string | null;
  prix_achat?: number;
  prix_vente: number;
  quantite: number;
  seuil_alerte: number;
  imei_ou_serie: string;
  photo: string;
  magasin_id: number;
  created_at?: string;
}

export interface VenteLigne {
  id: number;
  vente_id: number;
  article_id: number;
  article_nom?: string;
  article_reference?: string;
  article_imei?: string;
  article_code_barres?: string;
  quantite: number;
  prix_unitaire: number;
  prix_achat_unitaire?: number;
}

export interface Vente {
  id: number;
  date: string;
  client_id: number | null;
  client_nom?: string | null;
  client_telephone?: string;
  client_adresse?: string;
  client_email?: string;
  employe_id: number;
  employe_nom?: string;
  employe_poste?: string;
  total: number;
  remise: number;
  montant_recu?: number | null;
  monnaie_rendue?: number;
  note?: string;
  mode_paiement: ModePaiement;
  statut: StatutVente;
  annulee_par: number | null;
  annulee_par_nom?: string | null;
  date_annulation: string | null;
  motif_annulation: string | null;
  magasin_id: number;
  lignes?: VenteLigne[];
  benefice?: number;
}

export interface AchatLigne {
  id: number;
  achat_id: number;
  article_id: number;
  article_nom?: string;
  article_reference?: string;
  quantite: number;
  prix_achat: number;
}

export interface Achat {
  id: number;
  date: string;
  fournisseur_id: number | null;
  fournisseur_nom?: string | null;
  employe_id: number;
  employe_nom?: string;
  total: number;
  statut: string;
  magasin_id: number;
  lignes?: AchatLigne[];
}

export interface Mouvement {
  id: number;
  article_id: number;
  article_nom?: string;
  article_reference?: string;
  type: TypeMouvement;
  quantite: number;
  motif: string;
  date: string;
  employe_id: number;
  employe_nom?: string;
  vente_id: number | null;
  achat_id: number | null;
  magasin_id: number;
}

export interface Depense {
  id: number;
  libelle: string;
  montant: number;
  categorie: string;
  date: string;
  employe_id: number;
  employe_nom?: string;
  magasin_id: number;
}

export interface JournalItem {
  id: number;
  date_heure: string;
  employe_id: number | null;
  employe_nom?: string | null;
  employe_role?: string | null;
  action: 'creation' | 'modification' | 'annulation' | 'suppression' | 'connexion';
  entite: string;
  entite_id: number | null;
  anciennes_valeurs: Record<string, unknown> | null;
  nouvelles_valeurs: Record<string, unknown> | null;
  magasin_id: number;
}

export interface DashboardData {
  ca_jour: number;
  ca_semaine: number;
  ca_mois: number;
  ventes_recentes: Vente[];
  articles_stock_bas: Array<{
    id: number;
    nom: string;
    reference: string;
    quantite: number;
    seuil_alerte: number;
  }>;
  benefice_total?: number;
  benefice_net_mois?: number;
  depenses_mois?: number;
  valeur_stock_achat?: number;
  valeur_stock_vente?: number;
  repartition_paiements?: Array<{
    mode: ModePaiement;
    nb_ventes: number;
    total: number;
  }>;
  top_articles?: Array<{
    id: number;
    nom: string;
    reference: string;
    quantite_vendue: number;
    ca: number;
  }>;
  classement_employes?: Array<{
    id: number;
    nom: string;
    role: UserRole;
    nb_ventes: number;
    ca: number;
  }>;
  alertes_anomalies?: Array<{
    id: number;
    date: string;
    total: number;
    remise: number;
    statut: StatutVente;
    motif_annulation: string | null;
    employe_nom: string;
  }>;
  graphique_ventes?: Array<{
    jour: string;
    ca: number;
    nb_ventes: number;
  }>;
}

export interface TraceabilityArticle {
  article: Article;
  ventes: Array<{
    vente_id: number;
    date: string;
    statut: StatutVente;
    mode_paiement: ModePaiement;
    remise: number;
    quantite: number;
    prix_unitaire: number;
    prix_achat_unitaire: number;
    employe_id: number;
    employe_nom: string;
    client_id: number | null;
    client_nom: string | null;
  }>;
  mouvements: Mouvement[];
}

export interface TraceabilityEmploye {
  employe: Employe;
  resume: {
    nb_ventes_validees: number;
    nb_ventes_annulees: number;
    chiffre_affaires: number;
    total_remises: number;
  };
  ventes: Vente[];
  annulations_effectuees: Array<{
    id: number;
    date: string;
    date_annulation: string;
    motif_annulation: string;
    total: number;
  }>;
  articles_vendus: Array<{
    id: number;
    nom: string;
    reference: string;
    total_quantite: number;
    total_ca: number;
  }>;
  articles_jamais_vendus: Array<{
    id: number;
    nom: string;
    reference: string;
    quantite: number;
  }>;
}

export interface TraceabilityVente {
  vente: Vente;
  mouvements: Mouvement[];
  journal: JournalItem[];
}

export interface EditorPlatformResume {
  nb_magasins: number;
  nb_magasins_actifs: number;
  nb_magasins_suspendus: number;
  nb_utilisateurs: number;
  nb_ventes_validees: number;
  ca_total: number;
  nb_licences_actives: number;
}

export interface EditorMagasinSummary extends Magasin {
  patron_nom: string;
  patron_email: string;
  patron_actif: number;
  nb_employes: number;
  nb_employes_actifs: number;
  nb_articles: number;
  nb_ventes: number;
  ca_total: number;
  derniere_activite: string | null;
  suspendu: boolean;
  licence_statut: LicenceStatus;
}

export interface EditorMagasinDetail {
  magasin: EditorMagasinSummary;
  employes: Employe[];
  licences: LicenceRecord[];
  ventes_recentes: Array<{
    id: number;
    date: string;
    total: number;
    remise: number;
    mode_paiement: ModePaiement;
    statut: StatutVente;
    employe_nom: string;
    client_nom: string | null;
  }>;
  articles_stock_bas: Array<{
    id: number;
    nom: string;
    reference: string;
    quantite: number;
    seuil_alerte: number;
  }>;
}
