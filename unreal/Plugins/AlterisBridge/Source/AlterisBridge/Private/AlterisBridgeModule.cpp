#include "AlterisBridgeModule.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/MeshComponent.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonSerializer.h"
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
#include "Misc/PackageName.h"
#include "UnrealClient.h"

void FAlterisBridgeModule::StartupModule()
{
    Directory = FPlatformMisc::GetEnvironmentVariable(TEXT("ALTERIS_SESSION_DIR"));
    if (Directory.IsEmpty() || !IFileManager::Get().DirectoryExists(*Directory))
    {
        return;
    }
    UseWebRTC = FPlatformMisc::GetEnvironmentVariable(TEXT("ALTERIS_PIXEL_STREAMING")) == TEXT("1");
    if (!UseWebRTC)
    {
        Screenshot = UGameViewportClient::OnScreenshotCaptured().AddRaw(this, &FAlterisBridgeModule::Capture);
    }
    Ticker = FTSTicker::GetCoreTicker().AddTicker(
        FTickerDelegate::CreateRaw(this, &FAlterisBridgeModule::Tick), 0.02f);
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
    const FString Requested = FPaths::Combine(Directory, TEXT("stage-to-load.txt"));
    FString Map;
    if (FFileHelper::LoadFileToString(Map, *Requested) && IFileManager::Get().Delete(*Requested))
    {
        if (!Map.StartsWith(TEXT("/Game/")) || !FPackageName::DoesPackageExist(Map))
        {
            FFileHelper::SaveStringToFile(TEXT("The selected stage was not cooked into this package."),
                *FPaths::Combine(Directory, TEXT("error.txt")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
            return false;
        }
        UGameplayStatics::OpenLevel(World, FName(*Map));
        return true;
    }
    if (StageWorld.Get() != World)
    {
        StageWorld = World;
        FaceMorphs.Reset();
        CurrentWeights.Reset();
        VisibleComponents.Reset();
        CharacterFound = false;
    }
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
                    static const FName Names[] = {
                        TEXT("jawOpen"), TEXT("mouthClose"), TEXT("mouthFunnel"), TEXT("mouthPucker"),
                        TEXT("mouthStretchLeft"), TEXT("mouthStretchRight"), TEXT("mouthSmileLeft"),
                        TEXT("mouthSmileRight"), TEXT("mouthFrownLeft"), TEXT("mouthFrownRight"),
                        TEXT("browInnerUp"), TEXT("browDownLeft"), TEXT("browDownRight"),
                        TEXT("eyeBlinkLeft"), TEXT("eyeBlinkRight"),
                    };
                    for (const FName Name : Names)
                    {
                        if (Asset->FindMorphTarget(Name))
                        {
                            FaceMorphs.Add(Name, Mesh);
                        }
                    }
                }
            }
            TArray<TSharedPtr<FJsonValue>> Layers;
            TInlineComponentArray<UMeshComponent*> Components(Actors[0]);
            for (UMeshComponent* Component : Components)
            {
                if (!Component->IsVisible())
                {
                    continue;
                }
                FString Name = Component->GetName();
                VisibleComponents.Add(Name, Component);
                TSharedRef<FJsonObject> Layer = MakeShared<FJsonObject>();
                Layer->SetStringField(TEXT("id"), Name);
                Layer->SetStringField(TEXT("type"), Component->GetClass()->GetName());
                TArray<TSharedPtr<FJsonValue>> Slots;
                for (const FName Slot : Component->GetMaterialSlotNames())
                {
                    Slots.Add(MakeShared<FJsonValueString>(Slot.ToString()));
                }
                Layer->SetArrayField(TEXT("material_slots"), Slots);
                if (USkeletalMeshComponent* Skeletal = Cast<USkeletalMeshComponent>(Component))
                {
                    Layer->SetNumberField(TEXT("bones"), Skeletal->GetNumBones());
                }
                Layers.Add(MakeShared<FJsonValueObject>(Layer));
            }
            if (CharacterFound)
            {
                TSharedRef<FJsonObject> Inspection = MakeShared<FJsonObject>();
                Inspection->SetArrayField(TEXT("components"), Layers);
                TArray<TSharedPtr<FJsonValue>> Morphs;
                for (const auto& Pair : FaceMorphs)
                {
                    Morphs.Add(MakeShared<FJsonValueString>(Pair.Key.ToString()));
                }
                Inspection->SetArrayField(TEXT("morph_targets"), Morphs);
                FString Json;
                const TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&Json);
                FJsonSerializer::Serialize(Inspection, Writer);
                FFileHelper::SaveStringToFile(Json, *FPaths::Combine(Directory, TEXT("stage.json")),
                    FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
            }
        }
        if (!CharacterFound)
        {
            FFileHelper::SaveStringToFile(TEXT("The cooked map needs one AlterisSubject actor with a skeletal mesh."),
                *FPaths::Combine(Directory, TEXT("error.txt")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
            return false;
        }
    }
    FString PoseJson;
    TSharedPtr<FJsonObject> Pose;
    if (FFileHelper::LoadFileToString(PoseJson, *FPaths::Combine(Directory, TEXT("pose.json"))))
    {
        const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(PoseJson);
        FJsonSerializer::Deserialize(Reader, Pose);
    }
    const float BlinkPhase = FMath::Fmod(World->GetTimeSeconds(), 4.7f);
    const float Blink = FMath::Max(0.f, 1.f - FMath::Abs(BlinkPhase - 4.2f) / .11f);
    for (const auto& Pair : FaceMorphs)
    {
        if (USkeletalMeshComponent* Mesh = Pair.Value.Get())
        {
            double Weight = 0.0;
            if (Pair.Key == FName(TEXT("eyeBlinkLeft")) || Pair.Key == FName(TEXT("eyeBlinkRight")))
            {
                Weight = Blink;
            }
            else if (Pose.IsValid())
            {
                Pose->TryGetNumberField(Pair.Key.ToString(), Weight);
            }
            else if (Pair.Key == FName(TEXT("jawOpen")))
            {
                FString Value;
                if (FFileHelper::LoadFileToString(Value, *Control))
                {
                    Weight = FCString::Atof(*Value);
                }
            }
            float& Current = CurrentWeights.FindOrAdd(Pair.Key);
            Current = FMath::FInterpTo(Current, FMath::Clamp(static_cast<float>(Weight), 0.f, 1.f), DeltaSeconds, 20.f);
            Mesh->SetMorphTarget(Pair.Key, Current);
        }
    }
    const TArray<TSharedPtr<FJsonValue>>* Hidden = nullptr;
    if (Pose.IsValid() && Pose->TryGetArrayField(TEXT("hidden"), Hidden))
    {
        TSet<FString> Names;
        for (const auto& Value : *Hidden)
        {
            Names.Add(Value->AsString());
        }
        for (const auto& Pair : VisibleComponents)
        {
            if (UMeshComponent* Component = Pair.Value.Get())
            {
                Component->SetVisibility(!Names.Contains(Pair.Key));
            }
        }
    }
    CaptureElapsed += DeltaSeconds;
    if (!UseWebRTC && CaptureElapsed >= .125f && !FScreenshotRequest::IsScreenshotRequested())
    {
        CaptureElapsed = 0.f;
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
