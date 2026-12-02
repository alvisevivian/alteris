#include "AlterisBridgeModule.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "Engine/SkeletalMesh.h"
#include "ImageCore.h"
#include "HAL/PlatformMisc.h"
#include "GameFramework/Actor.h"
#include "HAL/FileManager.h"
#include "ImageUtils.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"

void FAlterisBridgeModule::StartupModule()
{
    Directory = FPlatformMisc::GetEnvironmentVariable(TEXT("ALTERIS_SESSION_DIR"));
    if (Directory.IsEmpty() || !IFileManager::Get().DirectoryExists(*Directory))
    {
        return;
    }
    Screenshot = UGameViewportClient::OnScreenshotCaptured().AddRaw(this, &FAlterisBridgeModule::Capture);
    Ticker = FTSTicker::GetCoreTicker().AddTicker(
        FTickerDelegate::CreateRaw(this, &FAlterisBridgeModule::Tick), 0.125f);
}

bool FAlterisBridgeModule::Tick(float DeltaSeconds)
{
    const FString Control = FPaths::Combine(Directory, TEXT("jaw.txt"));
    if (!IFileManager::Get().DirectoryExists(*Directory) ||
        (FDateTime::UtcNow() - IFileManager::Get().GetTimeStamp(*Control)).GetTotalSeconds() > 100)
    {
        FPlatformMisc::RequestExit(false);
        return false;
    }
    if (!GEngine || !GEngine->GameViewport) return true;
    UWorld* World = GEngine->GameViewport->GetWorld();
    if (!World || !World->HasBegunPlay()) return true;
    if (!CharacterFound)
    {
        TArray<AActor*> Actors;
        UGameplayStatics::GetAllActorsWithTag(World, FName(TEXT("AlterisSubject")), Actors);
        if (Actors.Num() == 1)
        {
            TInlineComponentArray<USkeletalMeshComponent*> Meshes(Actors[0]);
            for (USkeletalMeshComponent* Mesh : Meshes)
            {
                if (const USkeletalMesh* Asset = Mesh->GetSkeletalMeshAsset())
                {
                    CharacterFound = true;
                    if (Asset->FindMorphTarget(FName(TEXT("jawOpen")))) Mouth = Mesh;
                }
            }
        }
        if (!CharacterFound)
        {
            FFileHelper::SaveStringToFile(TEXT("The cooked map needs one AlterisSubject actor with a skeletal mesh."),
                *FPaths::Combine(Directory, TEXT("error.txt")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
            return false;
        }
    }
    if (Mouth.IsValid())
    {
        FString Value;
        if (FFileHelper::LoadFileToString(Value, *Control))
        {
            Mouth->SetMorphTarget(FName(TEXT("jawOpen")), FMath::Clamp(FCString::Atof(*Value), 0.f, 1.f));
        }
    }
    if (FPlatformMisc::GetEnvironmentVariable(TEXT("ALTERIS_PIXEL_STREAMING")) != TEXT("1")
        && !FScreenshotRequest::IsScreenshotRequested())
    {
        AwaitingFrame = true;
        FScreenshotRequest::RequestScreenshot(false);
    }
    return true;
}

void FAlterisBridgeModule::Capture(int32 Width, int32 Height, const TArray<FColor>& Pixels)
{
    if (!AwaitingFrame || Width < 1 || Height < 1 || Pixels.Num() != Width * Height) return;
    AwaitingFrame = false;
    TArray64<uint8> Encoded;
    if (FImageUtils::CompressImage(Encoded, TEXT("jpg"), FImageView(Pixels.GetData(), Width, Height, EGammaSpace::sRGB), 80))
    {
        const FString Temp = FPaths::Combine(Directory, TEXT("frame.tmp"));
        const FString Frame = FPaths::Combine(Directory, TEXT("frame.jpg"));
        if (FFileHelper::SaveArrayToFile(Encoded, *Temp))
        {
            IFileManager::Get().Move(*Frame, *Temp, true);
        }
    }
}

void FAlterisBridgeModule::ShutdownModule()
{
    if (Ticker.IsValid()) FTSTicker::GetCoreTicker().RemoveTicker(Ticker);
    if (Screenshot.IsValid()) UGameViewportClient::OnScreenshotCaptured().Remove(Screenshot);
}

IMPLEMENT_MODULE(FAlterisBridgeModule, AlterisBridge)
