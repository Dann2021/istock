"""Modèles SQLModel (tables relationnelles + schémas de sérialisation/validation FastAPI)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from pydantic import ConfigDict
from sqlalchemy import CheckConstraint, Index, UniqueConstraint
from sqlmodel import Field, SQLModel


def utc_now_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def utc_today_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


# ---------------------------------------------------------------------------
# Modèles ORM SQLModel (tables SQL)
# ---------------------------------------------------------------------------

class EditeurConfig(SQLModel, table=True):
    __tablename__ = "editeur_config"

    id: Optional[int] = Field(default=1, primary_key=True)
    passcode_hash: str
    updated_at: str = Field(default_factory=utc_now_str)


class User(SQLModel, table=True):
    __tablename__ = "user"
    __table_args__ = (
        CheckConstraint("role IN ('patron', 'gerant', 'vendeur')", name="ck_user_role"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    nom: str
    email: str = Field(unique=True, index=True)
    motdepasse: str
    role: str
    actif: int = Field(default=1)
    created_at: str = Field(default_factory=utc_now_str)


class Magasin(SQLModel, table=True):
    __tablename__ = "magasin"

    id: Optional[int] = Field(default=None, primary_key=True)
    nom: str
    adresse: str = Field(default="")
    telephone: str = Field(default="")
    email: str = Field(default="")
    nif_rccm: str = Field(default="")
    pied_facture: str = Field(default="")
    taux_tva: int = Field(default=0)
    logo: str = Field(default="")
    devise: str = Field(default="XAF")
    patron_id: int = Field(foreign_key="user.id")
    created_at: str = Field(default_factory=utc_now_str)


class Employe(SQLModel, table=True):
    __tablename__ = "employe"

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", unique=True)
    magasin_id: int = Field(foreign_key="magasin.id", index=True)
    poste: str
    salaire: Optional[int] = Field(default=None)
    date_embauche: str = Field(default_factory=utc_today_str)


class Categorie(SQLModel, table=True):
    __tablename__ = "categorie"
    __table_args__ = (UniqueConstraint("nom", "magasin_id", name="uq_categorie_nom_magasin"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    nom: str
    magasin_id: int = Field(foreign_key="magasin.id", index=True)


class Fournisseur(SQLModel, table=True):
    __tablename__ = "fournisseur"

    id: Optional[int] = Field(default=None, primary_key=True)
    nom: str
    telephone: str = Field(default="")
    adresse: str = Field(default="")
    magasin_id: int = Field(foreign_key="magasin.id", index=True)


class Client(SQLModel, table=True):
    __tablename__ = "client"

    id: Optional[int] = Field(default=None, primary_key=True)
    nom: str
    telephone: str = Field(default="")
    email: str = Field(default="")
    adresse: str = Field(default="")
    magasin_id: int = Field(foreign_key="magasin.id", index=True)


class Article(SQLModel, table=True):
    __tablename__ = "article"
    __table_args__ = (
        UniqueConstraint("reference", "magasin_id", name="uq_article_ref_magasin"),
        CheckConstraint("prix_achat >= 0", name="ck_article_pa"),
        CheckConstraint("prix_vente >= 0", name="ck_article_pv"),
        CheckConstraint("quantite >= 0", name="ck_article_qty"),
        CheckConstraint("seuil_alerte >= 0", name="ck_article_seuil"),
        Index("idx_article_magasin", "magasin_id"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    nom: str
    reference: str
    code_barres: str = Field(default="")
    categorie_id: Optional[int] = Field(default=None, foreign_key="categorie.id")
    prix_achat: int
    prix_vente: int
    quantite: int = Field(default=0)
    seuil_alerte: int = Field(default=3)
    imei_ou_serie: str = Field(default="")
    photo: str = Field(default="")
    magasin_id: int = Field(foreign_key="magasin.id")
    created_at: str = Field(default_factory=utc_now_str)


class Vente(SQLModel, table=True):
    __tablename__ = "vente"
    __table_args__ = (
        CheckConstraint("total >= 0", name="ck_vente_total"),
        CheckConstraint("remise >= 0", name="ck_vente_remise"),
        CheckConstraint(
            "mode_paiement IN ('especes', 'mobile_money', 'carte', 'virement')",
            name="ck_vente_paiement",
        ),
        CheckConstraint("statut IN ('validee', 'annulee')", name="ck_vente_statut"),
        Index("idx_vente_magasin_date", "magasin_id", "date"),
        Index("idx_vente_employe", "employe_id"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    date: str = Field(default_factory=utc_now_str)
    client_id: Optional[int] = Field(default=None, foreign_key="client.id")
    employe_id: int = Field(foreign_key="employe.id")
    total: int
    remise: int = Field(default=0)
    montant_recu: Optional[int] = Field(default=None)
    monnaie_rendue: int = Field(default=0)
    note: str = Field(default="")
    mode_paiement: str = Field(default="especes")
    statut: str = Field(default="validee")
    annulee_par: Optional[int] = Field(default=None, foreign_key="employe.id")
    date_annulation: Optional[str] = Field(default=None)
    motif_annulation: Optional[str] = Field(default=None)
    magasin_id: int = Field(foreign_key="magasin.id")


class Ligne(SQLModel, table=True):
    __tablename__ = "ligne"
    __table_args__ = (
        CheckConstraint("quantite > 0", name="ck_ligne_qty"),
        CheckConstraint("prix_unitaire >= 0", name="ck_ligne_pu"),
        CheckConstraint("prix_achat_unitaire >= 0", name="ck_ligne_pa"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    vente_id: int = Field(foreign_key="vente.id", index=True)
    article_id: int = Field(foreign_key="article.id")
    quantite: int
    prix_unitaire: int
    prix_achat_unitaire: int = Field(default=0)


class Achat(SQLModel, table=True):
    __tablename__ = "achat"
    __table_args__ = (
        CheckConstraint("total >= 0", name="ck_achat_total"),
        CheckConstraint("statut IN ('recu', 'en_attente', 'annule')", name="ck_achat_statut"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    date: str = Field(default_factory=utc_now_str)
    fournisseur_id: Optional[int] = Field(default=None, foreign_key="fournisseur.id")
    employe_id: int = Field(foreign_key="employe.id")
    total: int
    statut: str = Field(default="recu")
    magasin_id: int = Field(foreign_key="magasin.id", index=True)


class AchatLigne(SQLModel, table=True):
    __tablename__ = "achat_ligne"
    __table_args__ = (
        CheckConstraint("quantite > 0", name="ck_achat_ligne_qty"),
        CheckConstraint("prix_achat >= 0", name="ck_achat_ligne_pa"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    achat_id: int = Field(foreign_key="achat.id", index=True)
    article_id: int = Field(foreign_key="article.id")
    quantite: int
    prix_achat: int


class Mouvement(SQLModel, table=True):
    __tablename__ = "mouvement"
    __table_args__ = (
        CheckConstraint(
            "type IN ('entree', 'sortie', 'ajustement', 'retour', 'annulation')",
            name="ck_mouvement_type",
        ),
        Index("idx_mouvement_article", "article_id", "date"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    article_id: int = Field(foreign_key="article.id")
    type: str
    quantite: int
    motif: str = Field(default="")
    date: str = Field(default_factory=utc_now_str)
    employe_id: int = Field(foreign_key="employe.id")
    vente_id: Optional[int] = Field(default=None, foreign_key="vente.id")
    achat_id: Optional[int] = Field(default=None, foreign_key="achat.id")
    magasin_id: int = Field(foreign_key="magasin.id", index=True)


class Depense(SQLModel, table=True):
    __tablename__ = "depense"
    __table_args__ = (CheckConstraint("montant > 0", name="ck_depense_montant"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    libelle: str
    montant: int
    categorie: str
    date: str = Field(default_factory=utc_today_str)
    employe_id: int = Field(foreign_key="employe.id")
    magasin_id: int = Field(foreign_key="magasin.id", index=True)


class Journal(SQLModel, table=True):
    __tablename__ = "journal"
    __table_args__ = (
        CheckConstraint(
            "action IN ('creation', 'modification', 'annulation', 'suppression', 'connexion')",
            name="ck_journal_action",
        ),
        Index("idx_journal_magasin_date", "magasin_id", "date_heure"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    date_heure: str = Field(default_factory=utc_now_str)
    employe_id: Optional[int] = Field(default=None, foreign_key="employe.id")
    action: str
    entite: str
    entite_id: Optional[int] = Field(default=None)
    anciennes_valeurs: Optional[str] = Field(default=None)
    nouvelles_valeurs: Optional[str] = Field(default=None)
    magasin_id: int = Field(foreign_key="magasin.id")


class Licence(SQLModel, table=True):
    __tablename__ = "licence"
    __table_args__ = (CheckConstraint("type IN ('vie', 'limitee')", name="ck_licence_type"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    cle: str = Field(unique=True, index=True)
    magasin_id: Optional[int] = Field(default=None, foreign_key="magasin.id", index=True)
    type: str
    duree_mois: Optional[int] = Field(default=None)
    date_activation: Optional[str] = Field(default=None)
    date_expiration: Optional[str] = Field(default=None)
    active: int = Field(default=1)
    created_at: str = Field(default_factory=utc_now_str)


class RefreshTokenRecord(SQLModel, table=True):
    """Persistance des Refresh Tokens JWT pour rotation, révocation et détection de réutilisation."""

    __tablename__ = "refresh_token"

    id: Optional[int] = Field(default=None, primary_key=True)
    jti: str = Field(unique=True, index=True)
    sub: str
    scope: str = Field(default="magasin")
    user_id: Optional[int] = Field(default=None, index=True)
    magasin_id: Optional[int] = Field(default=None, index=True)
    expires_at: int
    revoked: int = Field(default=0)
    replaced_by: Optional[str] = Field(default=None)
    created_at: str = Field(default_factory=utc_now_str)


# ---------------------------------------------------------------------------
# Schémas SQLModel de requêtes & réponses API (sérialisation FastAPI)
# ---------------------------------------------------------------------------

class SchemaBase(SQLModel):
    model_config = ConfigDict(extra="ignore")


class VerifierCleRequest(SchemaBase):
    cle: str = ""


class VerifierCleResponse(SchemaBase):
    valide: bool
    type: str
    duree_mois: Optional[int] = None
    cle: str


class OnboardingRequest(SchemaBase):
    cle: str = ""
    nom: str = ""
    email: str = ""
    motdepasse: str = ""
    magasin_nom: str = ""
    magasin_adresse: str = ""
    magasin_telephone: str = ""
    magasin_logo: str = ""
    devise: str = "XAF"
    secteur: str = "general"


class ConnexionRequest(SchemaBase):
    email: str = ""
    motdepasse: str = ""


class RefreshTokenRequest(SchemaBase):
    refresh_token: str = ""


class LogoutRequest(SchemaBase):
    refresh_token: Optional[str] = None


class AuthUserSchema(SchemaBase):
    user_id: int
    employe_id: int
    magasin_id: int
    nom: str
    email: str
    role: str
    poste: str
    actif: Optional[int] = 1


class ChangePasswordRequest(SchemaBase):
    ancien_motdepasse: str = ""
    nouveau_motdepasse: str = ""


class MagasinSchema(SchemaBase):
    id: int
    nom: str
    adresse: str
    telephone: str
    email: str = ""
    nif_rccm: str = ""
    pied_facture: str = ""
    taux_tva: int = 0
    logo: str
    devise: str
    patron_id: int
    created_at: str


class LicenceSchema(SchemaBase):
    id: int
    cle: str
    magasin_id: Optional[int] = None
    type: str
    duree_mois: Optional[int] = None
    date_activation: Optional[str] = None
    date_expiration: Optional[str] = None
    active: int
    created_at: str
    magasin_nom: Optional[str] = None
    magasin_devise: Optional[str] = None


class LicenceEvaluationSchema(SchemaBase):
    statut: str
    lecture_seule: bool
    alerte_expiration: bool
    jours_restants: Optional[int] = None
    message: str
    licence: Optional[dict[str, Any]] = None


class AuthSessionResponse(SchemaBase):
    token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    utilisateur: AuthUserSchema
    magasin: MagasinSchema
    licence: LicenceEvaluationSchema


class AuthMeResponse(SchemaBase):
    utilisateur: AuthUserSchema
    magasin: MagasinSchema
    licence: LicenceEvaluationSchema


class EditeurInitRequest(SchemaBase):
    passcode: str = ""


class EditeurLoginRequest(SchemaBase):
    passcode: str = ""


class EditeurSessionResponse(SchemaBase):
    token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    role: str = "editeur"
    configured: Optional[bool] = None


class EditeurEtatResponse(SchemaBase):
    configured: bool
    env_managed: bool


class GenererLicenceRequest(SchemaBase):
    type: str = ""
    duree_mois: Optional[int] = None


class ProlongerLicenceRequest(SchemaBase):
    mois: int = 0


class RenouvelerLicenceRequest(SchemaBase):
    cle: str = ""


class MagasinUpdateRequest(SchemaBase):
    nom: str = ""
    adresse: str = ""
    telephone: str = ""
    email: str = ""
    nif_rccm: str = ""
    pied_facture: str = ""
    taux_tva: Any = 0
    logo: str = ""
    devise: Optional[str] = None


class EmployeCreateRequest(SchemaBase):
    nom: str = ""
    email: str = ""
    motdepasse: str = ""
    role: str = ""
    poste: str = ""
    salaire: Optional[int] = None
    date_embauche: Optional[str] = None


class EmployeUpdateRequest(SchemaBase):
    actif: Optional[bool] = None
    role: Optional[str] = None
    poste: Optional[str] = None
    salaire: Optional[int] = None
    motdepasse: Optional[str] = None


class CategorieCreateRequest(SchemaBase):
    nom: str = ""


class FournisseurPayloadRequest(SchemaBase):
    nom: str = ""
    telephone: str = ""
    adresse: str = ""


class ClientPayloadRequest(SchemaBase):
    nom: str = ""
    telephone: str = ""
    email: str = ""
    adresse: str = ""


class ArticlePayloadRequest(SchemaBase):
    nom: str = ""
    reference: str = ""
    code_barres: str = ""
    categorie_id: Optional[int] = None
    prix_achat: Any = None
    prix_vente: Any = None
    quantite: Any = 0
    seuil_alerte: Any = 3
    imei_ou_serie: str = ""
    photo: str = ""


class AjustementStockRequest(SchemaBase):
    article_id: Any = None
    type: str = "ajustement"
    quantite: Any = None
    motif: str = ""


class VenteLigneInput(SchemaBase):
    article_id: Any = None
    quantite: Any = None
    prix_unitaire: Optional[Any] = None


class VenteCreateRequest(SchemaBase):
    client_id: Optional[int] = None
    remise: Any = 0
    montant_recu: Optional[Any] = None
    note: str = ""
    mode_paiement: str = "especes"
    lignes: list[dict[str, Any]] = Field(default_factory=list)


class VenteAnnulerRequest(SchemaBase):
    motif: str = ""


class AchatCreateRequest(SchemaBase):
    fournisseur_id: Optional[int] = None
    statut: str = "recu"
    lignes: list[dict[str, Any]] = Field(default_factory=list)


class DepenseCreateRequest(SchemaBase):
    libelle: str = ""
    montant: Any = None
    categorie: str = ""
    date: Optional[str] = None


class EditeurCreateMagasinRequest(SchemaBase):
    magasin_nom: str = ""
    adresse: str = ""
    telephone: str = ""
    devise: str = "XAF"
    secteur: str = "general"
    nom: str = ""
    email: str = ""
    motdepasse: str = ""
    type_licence: str = "limitee"
    duree_mois: Any = 12


class EditeurUpdateMagasinRequest(SchemaBase):
    nom: str = ""
    adresse: str = ""
    telephone: str = ""
    devise: str = "XAF"


class EditeurSuspensionRequest(SchemaBase):
    suspendu: bool = False


class EditeurResetPasswordRequest(SchemaBase):
    motdepasse: str = ""


class SanteResponse(SchemaBase):
    statut: str
    service: str
    framework: str
    orm: str
    devise_defaut: str
    redis: str
