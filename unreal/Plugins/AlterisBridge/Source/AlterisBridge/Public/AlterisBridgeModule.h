#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "Modules/ModuleManager.h"

class USkeletalMeshComponent;
class UMeshComponent;
class UWorld;
class ACameraActor;
class ULightComponent;
class UMaterialInstanceDynamic;
class FJsonObject;

class FAlterisBridgeModule final : public IModuleInterface
{
public:
    void StartupModule() override;
    void ShutdownModule() override;

private:
    bool Tick(float DeltaSeconds);
    void Capture(int32 Width, int32 Height, const TArray<FColor>& Pixels);
    void ApplyLook(const TSharedPtr<FJsonObject>& Pose);
    FString Directory;
    FTSTicker::FDelegateHandle Ticker;
    FDelegateHandle Screenshot;
    bool AwaitingFrame = false;
    TMap<FName, TWeakObjectPtr<USkeletalMeshComponent>> FaceMorphs;
    TMap<FName, float> CurrentWeights;
    TMap<FString, TWeakObjectPtr<UMeshComponent>> VisibleComponents;
    struct FColorBinding
    {
        TWeakObjectPtr<UMaterialInstanceDynamic> Material;
        FLinearColor Original;
    };
    TMap<FName, TArray<FColorBinding>> Colors;
    TWeakObjectPtr<ACameraActor> Camera;
    TWeakObjectPtr<ULightComponent> KeyLight;
    FTransform OriginalCamera;
    FVector CameraFocus = FVector::ZeroVector;
    float LightIntensity = 0.f;
    bool UseWebRTC = false;
    float CaptureElapsed = 0.f;
    bool CharacterFound = false;
    TWeakObjectPtr<UWorld> StageWorld;
};
