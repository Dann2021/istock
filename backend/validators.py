"""Validation stricte des données entrantes (messages en français)."""

from __future__ import annotations

import re
from typing import Any

from backend.config import MODES_PAIEMENT, ROLES_MAGASIN, TYPES_LICENCE, TYPES_MOUVEMENT

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


class ValidationError(Exception):
    def __init__(self, message: str, erreurs: dict[str, str] | None = None):
        super().__init__(message)
        self.message = message
        self.erreurs = erreurs or {}


def _non_empty_str(val: Any, min_len: int = 2) -> bool:
    return isinstance(val, str) and len(val.strip()) >= min_len


def _as_int(val: Any) -> int | None:
    try:
        if isinstance(val, bool):
            return None
        return int(val)
    except (TypeError, ValueError):
        return None


def valider_onboarding(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    if not _non_empty_str(data.get("cle"), 6):
        erreurs["cle"] = "La clé d'activation est requise."
    if not _non_empty_str(data.get("nom"), 2):
        erreurs["nom"] = "Le nom complet du patron est requis."
    email = str(data.get("email") or "").strip()
    if not EMAIL_RE.match(email):
        erreurs["email"] = "Adresse e-mail invalide."
    motdepasse = str(data.get("motdepasse") or "")
    if len(motdepasse) < 8:
        erreurs["motdepasse"] = "Le mot de passe doit contenir au moins 8 caractères."
    if not _non_empty_str(data.get("magasin_nom"), 2):
        erreurs["magasin_nom"] = "Le nom du magasin est requis."
    if erreurs:
        raise ValidationError("Données d'activation invalides.", erreurs)


def valider_employe(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    if not _non_empty_str(data.get("nom"), 2):
        erreurs["nom"] = "Le nom de l'employé est requis."
    email = str(data.get("email") or "").strip()
    if not EMAIL_RE.match(email):
        erreurs["email"] = "Adresse e-mail invalide."
    if len(str(data.get("motdepasse") or "")) < 6:
        erreurs["motdepasse"] = "Le mot de passe doit contenir au moins 6 caractères."
    raw_role = str(data.get("role") or "").strip().lower()
    role = "vendeur" if raw_role in ("caisse", "caissier", "caissière") else raw_role
    if role not in ("gerant", "vendeur"):
        erreurs["role"] = "Le rôle doit être 'gerant' ou 'vendeur' (caisse)."
    data["role"] = role
    if not _non_empty_str(data.get("poste"), 2):
        erreurs["poste"] = "L'intitulé du poste est requis."
    if data.get("salaire") is not None:
        sal = _as_int(data.get("salaire"))
        if sal is None or sal < 0:
            erreurs["salaire"] = "Le salaire doit être un entier positif en FCFA."
    if erreurs:
        raise ValidationError("Données employé invalides.", erreurs)


def valider_article(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    if not _non_empty_str(data.get("nom"), 2):
        erreurs["nom"] = "Le nom de l'article est requis."
    if not _non_empty_str(data.get("reference"), 2):
        erreurs["reference"] = "La référence interne est requise."
    pa = _as_int(data.get("prix_achat"))
    pv = _as_int(data.get("prix_vente"))
    qty = _as_int(data.get("quantite", 0))
    seuil = _as_int(data.get("seuil_alerte", 3))
    if pa is None or pa < 0:
        erreurs["prix_achat"] = "Le prix d'achat (FCFA) doit être >= 0."
    if pv is None or pv <= 0:
        erreurs["prix_vente"] = "Le prix de vente (FCFA) doit être > 0."
    if qty is None or qty < 0:
        erreurs["quantite"] = "La quantité doit être >= 0."
    if seuil is None or seuil < 0:
        erreurs["seuil_alerte"] = "Le seuil d'alerte doit être >= 0."
    if erreurs:
        raise ValidationError("Données article invalides.", erreurs)


def valider_vente(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    lignes = data.get("lignes")
    if not isinstance(lignes, list) or len(lignes) == 0:
        erreurs["lignes"] = "La vente doit comporter au moins un article."
    else:
        for idx, ligne in enumerate(lignes):
            if not isinstance(ligne, dict):
                erreurs[f"lignes.{idx}"] = "Ligne de vente invalide."
                continue
            aid = _as_int(ligne.get("article_id"))
            qty = _as_int(ligne.get("quantite"))
            if aid is None or aid <= 0:
                erreurs[f"lignes.{idx}.article_id"] = "Article invalide."
            if qty is None or qty <= 0:
                erreurs[f"lignes.{idx}.quantite"] = "La quantité vendue doit être > 0."
    remise = _as_int(data.get("remise", 0))
    if remise is None or remise < 0:
        erreurs["remise"] = "La remise (FCFA) ne peut pas être négative."
    mode = str(data.get("mode_paiement") or "especes")
    if mode not in MODES_PAIEMENT:
        erreurs["mode_paiement"] = "Mode de paiement non reconnu."
    if data.get("montant_recu") is not None and str(data.get("montant_recu")).strip() != "":
        recu = _as_int(data.get("montant_recu"))
        if recu is None or recu < 0:
            erreurs["montant_recu"] = "Le montant reçu doit être un entier positif en FCFA."
    if erreurs:
        raise ValidationError("Données de vente invalides.", erreurs)


def valider_achat(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    lignes = data.get("lignes")
    if not isinstance(lignes, list) or len(lignes) == 0:
        erreurs["lignes"] = "L'achat doit comporter au moins un article."
    else:
        for idx, ligne in enumerate(lignes):
            if not isinstance(ligne, dict):
                erreurs[f"lignes.{idx}"] = "Ligne d'achat invalide."
                continue
            aid = _as_int(ligne.get("article_id"))
            qty = _as_int(ligne.get("quantite"))
            pa = _as_int(ligne.get("prix_achat"))
            if aid is None or aid <= 0:
                erreurs[f"lignes.{idx}.article_id"] = "Article invalide."
            if qty is None or qty <= 0:
                erreurs[f"lignes.{idx}.quantite"] = "La quantité achetée doit être > 0."
            if pa is None or pa < 0:
                erreurs[f"lignes.{idx}.prix_achat"] = "Prix d'achat unitaire invalide."
    if erreurs:
        raise ValidationError("Données d'achat invalides.", erreurs)


def valider_ajustement_stock(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    aid = _as_int(data.get("article_id"))
    delta = _as_int(data.get("quantite"))
    mtype = str(data.get("type") or "ajustement")
    if aid is None or aid <= 0:
        erreurs["article_id"] = "Article invalide."
    if delta is None or delta == 0:
        erreurs["quantite"] = "La quantité doit être différente de 0."
    if mtype not in TYPES_MOUVEMENT:
        erreurs["type"] = "Type de mouvement invalide."
    if not _non_empty_str(data.get("motif"), 3):
        erreurs["motif"] = "Un motif d'au moins 3 caractères est obligatoire."
    if erreurs:
        raise ValidationError("Ajustement de stock invalide.", erreurs)


def valider_depense(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    if not _non_empty_str(data.get("libelle"), 2):
        erreurs["libelle"] = "Le libellé de la dépense est requis."
    if not _non_empty_str(data.get("categorie"), 2):
        erreurs["categorie"] = "La catégorie est requise."
    montant = _as_int(data.get("montant"))
    if montant is None or montant <= 0:
        erreurs["montant"] = "Le montant (FCFA) doit être strictement positif."
    if erreurs:
        raise ValidationError("Données de dépense invalides.", erreurs)


def valider_generation_licence(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    ltype = str(data.get("type") or "")
    if ltype not in TYPES_LICENCE:
        erreurs["type"] = "Le type de licence doit être 'vie' ou 'limitee'."
    if ltype == "limitee":
        duree = _as_int(data.get("duree_mois"))
        if duree is None or duree < 1 or duree > 120:
            erreurs["duree_mois"] = "La durée doit être comprise entre 1 et 120 mois."
    if erreurs:
        raise ValidationError("Paramètres de licence invalides.", erreurs)


def valider_creation_magasin_editeur(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    if not _non_empty_str(data.get("magasin_nom"), 2):
        erreurs["magasin_nom"] = "Le nom du magasin est requis."
    if not _non_empty_str(data.get("nom"), 2):
        erreurs["nom"] = "Le nom complet du patron est requis."
    email = str(data.get("email") or "").strip()
    if not EMAIL_RE.match(email):
        erreurs["email"] = "Adresse e-mail invalide."
    motdepasse = str(data.get("motdepasse") or "")
    if len(motdepasse) < 6:
        erreurs["motdepasse"] = "Le mot de passe doit contenir au moins 6 caractères."
    ltype = str(data.get("type_licence") or "limitee")
    if ltype not in TYPES_LICENCE:
        erreurs["type_licence"] = "Type de licence invalide ('vie' ou 'limitee')."
    if ltype == "limitee":
        duree = _as_int(data.get("duree_mois", 12))
        if duree is None or duree < 1 or duree > 120:
            erreurs["duree_mois"] = "La durée doit être comprise entre 1 et 120 mois."
    if erreurs:
        raise ValidationError("Données de création du magasin invalides.", erreurs)


def valider_modification_magasin_editeur(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    if not _non_empty_str(data.get("nom"), 2):
        erreurs["nom"] = "Le nom du magasin est requis."
    devise = str(data.get("devise") or "XAF").strip().upper()
    if len(devise) < 2 or len(devise) > 6:
        erreurs["devise"] = "La devise doit contenir entre 2 et 6 caractères."
    if erreurs:
        raise ValidationError("Informations du magasin invalides.", erreurs)


def valider_client(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    if not _non_empty_str(data.get("nom"), 2):
        erreurs["nom"] = "Le nom du client est requis."
    email = str(data.get("email") or "").strip()
    if email and not EMAIL_RE.match(email):
        erreurs["email"] = "Adresse e-mail client invalide."
    if erreurs:
        raise ValidationError("Données client invalides.", erreurs)


def valider_magasin_update(data: dict[str, Any]) -> None:
    erreurs: dict[str, str] = {}
    if not _non_empty_str(data.get("nom"), 2):
        erreurs["nom"] = "Le nom du magasin est requis."
    email = str(data.get("email") or "").strip()
    if email and not EMAIL_RE.match(email):
        erreurs["email"] = "Adresse e-mail du magasin invalide."
    tva = _as_int(data.get("taux_tva", 0))
    if tva is None or tva < 0 or tva > 30:
        erreurs["taux_tva"] = "Le taux de TVA doit être compris entre 0 et 30 %."
    if erreurs:
        raise ValidationError("Paramètres du magasin invalides.", erreurs)


def valider_role_valide(role: str) -> bool:
    return role in ROLES_MAGASIN
