#pragma once

#include "Containers/Ticker.h"
#include "Modules/ModuleManager.h"

class USkeletalMeshComponent;

class FAlterisBridgeModule final : public IModuleInterface
{
public:
    void StartupModule() override;
    void ShutdownModule() override;

private:
    bool Tick(float DeltaSeconds);
    void Capture(int32 Width, int32 Height, const TArray<FColor>& Pixels);
    FString Directory;
    FTSTicker::FDelegateHandle Ticker;
    FDelegateHandle Screenshot;
    bool AwaitingFrame = false;
    TWeakObjectPtr<USkeletalMeshComponent> Mouth;
    bool CharacterFound = false;
};
