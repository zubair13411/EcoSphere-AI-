"""Typed Pydantic v2 contracts for the EcoSphere AI F20 Python engine."""

from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field, field_validator


SiteCategory = Literal[
    "RIVER",
    "LAKE",
    "WETLAND",
    "COASTAL",
    "URBAN_DRAINAGE",
    "INDUSTRIAL_ADJACENT",
    "AGRICULTURAL",
    "FOREST",
    "URBAN",
    "GROUNDWATER",
    "OTHER",
]

QualityState = Literal[
    "VERIFIED",
    "ACCEPTABLE",
    "LIMITED",
    "INCOMPLETE",
    "UNVERIFIED",
    "UNAVAILABLE",
]

StationStatus = Literal[
    "EXISTING",
    "USER_PROPOSED",
    "SYSTEM_CANDIDATE",
    "FIELD_VERIFIED",
]

InfraStatus = Literal[
    "OPERATIONAL",
    "NEEDS_MAINTENANCE",
    "INSUFFICIENT_CAPACITY",
    "UNAVAILABLE",
    "PLANNED_PROCUREMENT",
    "UNKNOWN",
]

CostConfidence = Literal[
    "USER_ESTIMATE",
    "INSTITUTION_PRICE",
    "VERIFIED_QUOTE",
    "HISTORICAL_COST",
    "UNKNOWN",
]


class PilotProjectInput(BaseModel):
    id: str
    title: str = Field(min_length=2, max_length=200)
    description: str = ""
    organization: str = ""
    ownerName: str = ""
    environmentalDomain: str = "Water"
    objectives: list[str] = Field(default_factory=list)
    researchQuestions: list[str] = Field(default_factory=list)
    intendedOutcomes: list[str] = Field(default_factory=list)
    deploymentScope: str = ""
    startDate: Optional[str] = None
    monitoringDurationMonths: Optional[int] = Field(default=6, ge=1, le=120)


class SiteProfileInput(BaseModel):
    id: str
    siteName: str = Field(min_length=2, max_length=200)
    country: str = ""
    region: str = ""
    district: str = ""
    locality: str = ""
    description: str = ""
    siteCategory: SiteCategory = "RIVER"
    environmentalDomain: str = "Water"
    ownerInstitution: str = ""
    accessConditions: str = ""
    collectionDate: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    boundaryGeoJson: Optional[dict[str, Any]] = None
    sourceCrs: Optional[str] = None


class EnvironmentalObservationInput(BaseModel):
    id: str = ""
    parameterName: str
    domain: str = "water"
    value: Optional[float] = None
    textValue: Optional[str] = None
    unit: str = ""
    observedAt: Optional[str] = None
    samplingLocation: str = ""
    measurementMethod: str = ""
    dataSource: str = "manual_input"
    sourceModule: Optional[str] = None
    sourceRecordId: Optional[str] = None
    instrumentRef: Optional[str] = None
    qaQcStatus: str = "UNVERIFIED"
    uncertainty: Optional[str] = None
    referenceMin: Optional[float] = None
    referenceMax: Optional[float] = None
    referenceSource: Optional[str] = None
    referenceContext: Optional[str] = None
    notes: str = ""


class EcoSphereSourceRefInput(BaseModel):
    sourceModule: str
    sourceRecordId: str
    sourceRecordType: str = ""
    title: str = ""
    observedAt: Optional[str] = None
    updatedAt: Optional[str] = None
    qualityStatus: str = "UNVERIFIED"
    availability: Literal["AVAILABLE", "UNAVAILABLE"] = "AVAILABLE"
    summary: str = ""


class MonitoringLocationInput(BaseModel):
    id: str
    name: str
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    purpose: str = ""
    parameters: list[str] = Field(default_factory=list)
    accessRequirements: str = ""
    existingInfrastructure: str = ""
    stationStatus: StationStatus = "USER_PROPOSED"


class MonitoringRequirementInput(BaseModel):
    id: str = ""
    parameterId: str = ""
    parameterName: str
    domain: str = "water"
    unit: str = ""
    objective: str = ""
    measurementMethod: str = ""
    samplingMethod: str = ""
    frequencyPerMonth: Optional[float] = Field(default=None, gt=0, le=1000)
    frequencyLabel: str = ""
    locationIds: list[str] = Field(default_factory=list)
    instrumentCategory: str = ""
    requiresLab: bool = False
    qaQcNotes: str = ""
    responsibleRole: str = "Monitoring Coordinator"
    methodReferenceStatus: Literal["VERIFIED", "EXPERT_CONFIRMATION_REQUIRED"] = (
        "EXPERT_CONFIRMATION_REQUIRED"
    )
    methodReference: str = ""

    @field_validator("frequencyPerMonth")
    @classmethod
    def check_finite(cls, v: Optional[float]) -> Optional[float]:
        if v is not None and (v <= 0 or v != v):
            raise ValueError("Monitoring frequency must be positive.")
        return v


class InfrastructureItemInput(BaseModel):
    id: str
    name: str
    category: Literal[
        "EQUIPMENT",
        "LAB",
        "UTILITIES",
        "FACILITIES",
        "LOGISTICS",
        "PERSONNEL",
    ]
    quantityAvailable: float = Field(default=0, ge=0)
    quantityRequired: float = Field(default=0, ge=0)
    unit: str = "unit"
    status: InfraStatus = "UNKNOWN"
    condition: str = ""
    capacity: str = ""
    location: str = ""
    owner: str = ""
    maintenanceNotes: str = ""
    unitCost: Optional[float] = Field(default=None, ge=0)
    currency: Optional[str] = None
    costSource: str = ""


class BudgetProfileInput(BaseModel):
    currency: str = Field(default="USD", min_length=3, max_length=6)
    totalAvailableBudget: Optional[float] = Field(default=None, ge=0)
    fundingSource: str = ""
    budgetPeriodMonths: int = Field(default=6, ge=1, le=120)
    contingencyPercent: float = Field(default=0.0, ge=0, le=50)
    taxPercent: float = Field(default=0.0, ge=0, le=40)
    exchangeRates: dict[str, float] = Field(default_factory=dict)


class BudgetItemInput(BaseModel):
    id: str
    name: str
    category: Literal[
        "EQUIPMENT",
        "INSTALLATION",
        "PERSONNEL",
        "FIELDWORK",
        "LABORATORY",
        "TRANSPORT",
        "SOFTWARE",
        "OPERATING",
        "MAINTENANCE",
        "CONSUMABLES",
        "TRAINING",
        "OTHER",
    ]
    expenseType: Literal["CAPEX", "OPEX", "MAINTENANCE"] = "OPEX"
    recurrence: Literal["INITIAL", "MONTHLY", "ANNUAL"] = "INITIAL"
    quantity: float = Field(ge=0)
    unit: str = "unit"
    unitPrice: Optional[float] = Field(default=None, ge=0)
    currency: str = Field(default="USD", min_length=3, max_length=6)
    supplierOrSource: str = ""
    priceDate: Optional[str] = None
    costConfidence: CostConfidence = "USER_ESTIMATE"
    phase: str = ""
    notes: str = ""
    scenarioTier: Literal["MINIMUM", "STANDARD", "EXPANDED"] = "STANDARD"


class BlueprintRequestPayload(BaseModel):
    pilot: PilotProjectInput
    site: SiteProfileInput
    observations: list[EnvironmentalObservationInput] = Field(default_factory=list)
    sourceReferences: list[EcoSphereSourceRefInput] = Field(default_factory=list)
    unavailableModules: list[str] = Field(default_factory=list)
    monitoringLocations: list[MonitoringLocationInput] = Field(default_factory=list)
    monitoringRequirements: list[MonitoringRequirementInput] = Field(default_factory=list)
    infrastructure: list[InfrastructureItemInput] = Field(default_factory=list)
    budgetProfile: BudgetProfileInput = Field(default_factory=BudgetProfileInput)
    budgetItems: list[BudgetItemInput] = Field(default_factory=list)
    auxiliaryLayers: list[dict[str, Any]] = Field(default_factory=list)
    blueprintVersion: int = Field(default=1, ge=1)
    templateVersion: str = "f20-template-v1.0"
    generatorVersion: str = "f20-py-1.0.0"
    blueprintStatus: str = "GENERATED"
    authorName: str = ""
    generatedAtIso: Optional[str] = None
    changeSummary: str = "Initial generation"
    sectionOverrides: dict[str, str] = Field(default_factory=dict)
